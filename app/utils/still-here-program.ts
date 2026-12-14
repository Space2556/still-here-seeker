import {
  Connection,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import { Buffer } from 'buffer'

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL || 'https://still-here-api.vercel.app'

export const VAULT_PROGRAM_ID_STR =
  process.env.EXPO_PUBLIC_VAULT_PROGRAM_ID || 'HsbzAUrbZuhrsYtrmRYttZG8nRCkgLs5asc3xsmzFogz'

export function getVaultProgramId(): PublicKey {
  return new PublicKey(VAULT_PROGRAM_ID_STR)
}

export const VAULT_DISCRIMINATOR = new Uint8Array([228, 196, 82, 165, 98, 210, 235, 152])
const IX_INITIALIZE_VAULT = [48, 191, 163, 44, 71, 129, 63, 164]
const IX_UPDATE_VAULT = [67, 229, 185, 188, 226, 11, 210, 60]
const IX_CHECK_IN = [209, 253, 4, 217, 250, 241, 207, 50]
const IX_DEPOSIT = [242, 35, 198, 137, 82, 225, 242, 182]
const IX_WITHDRAW = [183, 18, 70, 156, 148, 109, 161, 34]
const IX_CLAIM_INHERITANCE = [250, 34, 9, 63, 155, 43, 165, 249]
const IX_CLOSE_VAULT = [141, 103, 17, 126, 72, 75, 29, 29]

export interface DecodedVault {
  vaultAddress: PublicKey
  lamports: number
  owner: PublicKey
  intervalSecs: number
  graceSecs: number
  lastCheckin: number
  heirsCount: number
  heirs: Array<{ pubkey: PublicKey; shareBps: number; claimed: boolean }>
  distributableLamports: number
  snapshotTaken: boolean
  bump: number
}

export function deriveVaultPda(owner: PublicKey, programId = getVaultProgramId()): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), owner.toBuffer()],
    programId,
  )
  return pda
}

function readI64LE(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true)
  const high = view.getInt32(offset + 4, true)
  return high * 4294967296 + low
}

function readU64LE(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true)
  const high = view.getUint32(offset + 4, true)
  return high * 4294967296 + low
}

function writeI64LE(view: DataView, offset: number, value: number) {
  const safe = Math.trunc(value)
  const low = safe >>> 0
  const high = Math.floor(safe / 4294967296) | 0
  view.setUint32(offset, low, true)
  view.setInt32(offset + 4, high, true)
}

function writeU64LE(view: DataView, offset: number, value: number) {
  const safe = Math.max(0, Math.floor(value))
  const low = safe >>> 0
  const high = Math.floor(safe / 4294967296) >>> 0
  view.setUint32(offset, low, true)
  view.setUint32(offset + 4, high, true)
}

export function decodeVaultState(
  vaultAddress: PublicKey,
  lamports: number,
  rawData: Uint8Array,
): DecodedVault | null {
  if (rawData.length < 250) return null
  for (let i = 0; i < 8; i++) {
    if (rawData[i] !== VAULT_DISCRIMINATOR[i]) return null
  }
  const view = new DataView(rawData.buffer, rawData.byteOffset, rawData.byteLength)
  const owner = new PublicKey(rawData.slice(8, 40))
  const intervalSecs = readI64LE(view, 40)
  const graceSecs = readI64LE(view, 48)
  const lastCheckin = readI64LE(view, 56)
  const heirsCount = rawData[64]

  const heirs: Array<{ pubkey: PublicKey; shareBps: number; claimed: boolean }> = []
  for (let i = 0; i < Math.min(5, heirsCount); i++) {
    const pkStart = 65 + i * 32
    const pubkey = new PublicKey(rawData.slice(pkStart, pkStart + 32))
    const shareBps = view.getUint16(225 + i * 2, true)
    const claimed = rawData[235 + i] === 1
    heirs.push({ pubkey, shareBps, claimed })
  }

  const distributableLamports = readU64LE(view, 240)
  const snapshotTaken = rawData[248] === 1
  const bump = rawData[249]

  return {
    vaultAddress,
    lamports,
    owner,
    intervalSecs,
    graceSecs,
    lastCheckin,
    heirsCount,
    heirs,
    distributableLamports,
    snapshotTaken,
    bump,
  }
}

export async function fetchVaultForOwner(
  connection: Connection,
  owner: PublicKey,
): Promise<DecodedVault | null> {
  const pda = deriveVaultPda(owner)
  const info = await connection.getAccountInfo(pda, 'confirmed')
  if (!info || !info.data) return null
  return decodeVaultState(pda, info.lamports, new Uint8Array(info.data))
}

function padHeirsAndShares(
  heirsInput: Array<{ pubkey: PublicKey; shareBps: number }>,
): { count: number; heirsBytes: Uint8Array; shares: number[] } {
  const count = Math.min(5, heirsInput.length)
  const heirsBytes = new Uint8Array(160)
  const shares = [0, 0, 0, 0, 0]
  for (let i = 0; i < count; i++) {
    heirsBytes.set(heirsInput[i].pubkey.toBytes(), i * 32)
    shares[i] = heirsInput[i].shareBps
  }
  return { count, heirsBytes, shares }
}

export function ixInitializeVault(params: {
  owner: PublicKey
  intervalSecs: number
  graceSecs: number
  heirs: Array<{ pubkey: PublicKey; shareBps: number }>
  initialDepositLamports: number
}): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(params.owner, programId)
  const { count, heirsBytes, shares } = padHeirsAndShares(params.heirs)

  const buf = new Uint8Array(203)
  buf.set(IX_INITIALIZE_VAULT, 0)
  const view = new DataView(buf.buffer)
  writeI64LE(view, 8, params.intervalSecs)
  writeI64LE(view, 16, params.graceSecs)
  buf[24] = count
  buf.set(heirsBytes, 25)
  for (let i = 0; i < 5; i++) view.setUint16(185 + i * 2, shares[i], true)
  writeU64LE(view, 195, params.initialDepositLamports)

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(buf),
  })
}

export function ixUpdateVault(params: {
  owner: PublicKey
  intervalSecs: number
  graceSecs: number
  heirs: Array<{ pubkey: PublicKey; shareBps: number }>
}): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(params.owner, programId)
  const { count, heirsBytes, shares } = padHeirsAndShares(params.heirs)

  const buf = new Uint8Array(195)
  buf.set(IX_UPDATE_VAULT, 0)
  const view = new DataView(buf.buffer)
  writeI64LE(view, 8, params.intervalSecs)
  writeI64LE(view, 16, params.graceSecs)
  buf[24] = count
  buf.set(heirsBytes, 25)
  for (let i = 0; i < 5; i++) view.setUint16(185 + i * 2, shares[i], true)

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(buf),
  })
}

export function ixCheckIn(owner: PublicKey): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(owner, programId)
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(IX_CHECK_IN),
  })
}

export function ixDeposit(owner: PublicKey, lamports: number): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(owner, programId)
  const buf = new Uint8Array(16)
  buf.set(IX_DEPOSIT, 0)
  writeU64LE(new DataView(buf.buffer), 8, lamports)
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(buf),
  })
}

export function ixWithdraw(owner: PublicKey, lamports: number): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(owner, programId)
  const buf = new Uint8Array(16)
  buf.set(IX_WITHDRAW, 0)
  writeU64LE(new DataView(buf.buffer), 8, lamports)
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(buf),
  })
}

export function ixClaimInheritance(owner: PublicKey, heir: PublicKey): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(owner, programId)
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: heir, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(IX_CLAIM_INHERITANCE),
  })
}

export function ixCloseVault(owner: PublicKey): TransactionInstruction {
  const programId = getVaultProgramId()
  const vault = deriveVaultPda(owner, programId)
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(IX_CLOSE_VAULT),
  })
}

export async function buildVersionedTx(
  connection: Connection,
  payer: PublicKey,
  instructions: TransactionInstruction[],
) {
  const {
    context: { slot: minContextSlot },
    value: latestBlockhash,
  } = await connection.getLatestBlockhashAndContext('confirmed')

  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: latestBlockhash.blockhash,
    instructions,
  }).compileToLegacyMessage()

  return {
    transaction: new VersionedTransaction(message),
    latestBlockhash,
    minContextSlot,
  }
}
