use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    declare_id,
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    program::invoke,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    system_program,
    sysvar::Sysvar,
};

declare_id!("HsbzAUrbZuhrsYtrmRYttZG8nRCkgLs5asc3xsmzFogz");

pub const MAX_HEIRS: usize = 5;
pub const VAULT_SPACE: usize = 250;
pub const VAULT_DISCRIMINATOR: [u8; 8] = [228, 196, 82, 165, 98, 210, 235, 152];

const IX_INITIALIZE_VAULT: [u8; 8] = [48, 191, 163, 44, 71, 129, 63, 164];
const IX_UPDATE_VAULT: [u8; 8] = [67, 229, 185, 188, 226, 11, 210, 60];
const IX_CHECK_IN: [u8; 8] = [209, 253, 4, 217, 250, 241, 207, 50];
const IX_DEPOSIT: [u8; 8] = [242, 35, 198, 137, 82, 225, 242, 182];
const IX_WITHDRAW: [u8; 8] = [183, 18, 70, 156, 148, 109, 161, 34];
const IX_CLAIM_INHERITANCE: [u8; 8] = [250, 34, 9, 63, 155, 43, 165, 249];
const IX_CLOSE_VAULT: [u8; 8] = [141, 103, 17, 126, 72, 75, 29, 29];

entrypoint!(process_instruction);

pub fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    if instruction_data.len() < 8 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let disc: [u8; 8] = instruction_data[0..8]
        .try_into()
        .map_err(|_| ProgramError::InvalidInstructionData)?;

    match disc {
        IX_INITIALIZE_VAULT => initialize_vault(program_id, accounts, instruction_data),
        IX_UPDATE_VAULT => update_vault(program_id, accounts, instruction_data),
        IX_CHECK_IN => check_in(program_id, accounts),
        IX_DEPOSIT => deposit(program_id, accounts, instruction_data),
        IX_WITHDRAW => withdraw(program_id, accounts, instruction_data),
        IX_CLAIM_INHERITANCE => claim_inheritance(program_id, accounts),
        IX_CLOSE_VAULT => close_vault(program_id, accounts),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

fn read_i64(data: &[u8], offset: usize) -> Result<i64, ProgramError> {
    let slice: [u8; 8] = data
        .get(offset..offset + 8)
        .ok_or(ProgramError::InvalidInstructionData)?
        .try_into()
        .map_err(|_| ProgramError::InvalidInstructionData)?;
    Ok(i64::from_le_bytes(slice))
}

fn read_u64(data: &[u8], offset: usize) -> Result<u64, ProgramError> {
    let slice: [u8; 8] = data
        .get(offset..offset + 8)
        .ok_or(ProgramError::InvalidInstructionData)?
        .try_into()
        .map_err(|_| ProgramError::InvalidInstructionData)?;
    Ok(u64::from_le_bytes(slice))
}

fn read_u16(data: &[u8], offset: usize) -> Result<u16, ProgramError> {
    let slice: [u8; 2] = data
        .get(offset..offset + 2)
        .ok_or(ProgramError::InvalidInstructionData)?
        .try_into()
        .map_err(|_| ProgramError::InvalidInstructionData)?;
    Ok(u16::from_le_bytes(slice))
}

fn validate_config(
    interval_secs: i64,
    grace_secs: i64,
    heirs_count: u8,
    shares_bytes: &[u8],
) -> ProgramResult {
    if interval_secs < 10 || grace_secs < 10 {
        msg!("Interval and grace must each be >= 10 seconds");
        return Err(ProgramError::InvalidArgument);
    }
    if heirs_count < 1 || (heirs_count as usize) > MAX_HEIRS {
        msg!("Heirs count must be between 1 and 5");
        return Err(ProgramError::InvalidArgument);
    }
    let mut sum: u32 = 0;
    for i in 0..(heirs_count as usize) {
        let bps = read_u16(shares_bytes, i * 2)?;
        if bps == 0 {
            msg!("Each active heir share must be > 0");
            return Err(ProgramError::InvalidArgument);
        }
        sum = sum.saturating_add(bps as u32);
    }
    if sum != 10_000 {
        msg!("Heir shares must sum to 10000 bps");
        return Err(ProgramError::InvalidArgument);
    }
    Ok(())
}

fn assert_vault_initialized(vault: &AccountInfo, program_id: &Pubkey) -> ProgramResult {
    if vault.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }
    let data = vault.try_borrow_data()?;
    if data.len() < VAULT_SPACE || data[0..8] != VAULT_DISCRIMINATOR {
        return Err(ProgramError::UninitializedAccount);
    }
    Ok(())
}

fn assert_owner_vault<'a>(
    program_id: &Pubkey,
    vault: &'a AccountInfo<'a>,
    owner: &'a AccountInfo<'a>,
) -> ProgramResult {
    if !owner.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if !vault.is_writable || !owner.is_writable {
        return Err(ProgramError::InvalidAccountData);
    }
    assert_vault_initialized(vault, program_id)?;

    let data = vault.try_borrow_data()?;
    let stored_owner = Pubkey::new_from_array(
        data[8..40]
            .try_into()
            .map_err(|_| ProgramError::InvalidAccountData)?,
    );
    if stored_owner != *owner.key {
        return Err(ProgramError::IllegalOwner);
    }
    let bump = data[249];
    let expected = Pubkey::create_program_address(&[b"vault", owner.key.as_ref(), &[bump]], program_id)?;
    if expected != *vault.key {
        return Err(ProgramError::InvalidSeeds);
    }
    Ok(())
}

fn initialize_vault(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    if data.len() < 203 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let owner = next_account_info(iter)?;
    let sys_prog = next_account_info(iter)?;

    if !owner.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if !vault.is_writable || !owner.is_writable {
        return Err(ProgramError::InvalidAccountData);
    }
    if *sys_prog.key != system_program::id() {
        return Err(ProgramError::IncorrectProgramId);
    }

    let (expected_pda, bump) = Pubkey::find_program_address(&[b"vault", owner.key.as_ref()], program_id);
    if expected_pda != *vault.key {
        return Err(ProgramError::InvalidSeeds);
    }
    if !vault.data_is_empty() {
        return Err(ProgramError::AccountAlreadyInitialized);
    }

    let interval_secs = read_i64(data, 8)?;
    let grace_secs = read_i64(data, 16)?;
    let heirs_count = data[24];
    let heirs_slice = &data[25..185];
    let shares_slice = &data[185..195];
    let initial_deposit = read_u64(data, 195)?;

    validate_config(interval_secs, grace_secs, heirs_count, shares_slice)?;

    let rent_min = Rent::get()?.minimum_balance(VAULT_SPACE);
    let total_lamports = rent_min
        .checked_add(initial_deposit)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    let seeds: &[&[u8]] = &[b"vault", owner.key.as_ref(), &[bump]];

    if vault.lamports() == 0 {
        invoke_signed(
            &system_instruction::create_account(
                owner.key,
                vault.key,
                total_lamports,
                VAULT_SPACE as u64,
                program_id,
            ),
            &[owner.clone(), vault.clone(), sys_prog.clone()],
            &[seeds],
        )?;
    } else {
        let shortfall = total_lamports.saturating_sub(vault.lamports());
        if shortfall > 0 {
            invoke(
                &system_instruction::transfer(owner.key, vault.key, shortfall),
                &[owner.clone(), vault.clone(), sys_prog.clone()],
            )?;
        }
        invoke_signed(
            &system_instruction::allocate(vault.key, VAULT_SPACE as u64),
            &[vault.clone()],
            &[seeds],
        )?;
        invoke_signed(
            &system_instruction::assign(vault.key, program_id),
            &[vault.clone()],
            &[seeds],
        )?;
    }

    let now = Clock::get()?.unix_timestamp;
    let mut dst = vault.try_borrow_mut_data()?;
    dst[0..8].copy_from_slice(&VAULT_DISCRIMINATOR);
    dst[8..40].copy_from_slice(owner.key.as_ref());
    dst[40..48].copy_from_slice(&interval_secs.to_le_bytes());
    dst[48..56].copy_from_slice(&grace_secs.to_le_bytes());
    dst[56..64].copy_from_slice(&now.to_le_bytes());
    dst[64] = heirs_count;
    dst[65..225].copy_from_slice(heirs_slice);
    dst[225..235].copy_from_slice(shares_slice);
    dst[235..240].fill(0);
    dst[240..248].fill(0);
    dst[248] = 0;
    dst[249] = bump;

    msg!("Still Here Vault initialized");
    Ok(())
}

fn update_vault(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() < 195 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let owner = next_account_info(iter)?;
    assert_owner_vault(program_id, vault, owner)?;

    let interval_secs = read_i64(data, 8)?;
    let grace_secs = read_i64(data, 16)?;
    let heirs_count = data[24];
    let heirs_slice = &data[25..185];
    let shares_slice = &data[185..195];
    validate_config(interval_secs, grace_secs, heirs_count, shares_slice)?;

    let now = Clock::get()?.unix_timestamp;
    let mut dst = vault.try_borrow_mut_data()?;
    if dst[248] == 1 {
        msg!("Vault already in inheritance claim mode");
        return Err(ProgramError::InvalidAccountData);
    }
    dst[40..48].copy_from_slice(&interval_secs.to_le_bytes());
    dst[48..56].copy_from_slice(&grace_secs.to_le_bytes());
    dst[56..64].copy_from_slice(&now.to_le_bytes());
    dst[64] = heirs_count;
    dst[65..225].copy_from_slice(heirs_slice);
    dst[225..235].copy_from_slice(shares_slice);
    dst[235..240].fill(0);

    msg!("Vault configuration updated");
    Ok(())
}

fn check_in(program_id: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let owner = next_account_info(iter)?;
    assert_owner_vault(program_id, vault, owner)?;

    let now = Clock::get()?.unix_timestamp;
    let mut dst = vault.try_borrow_mut_data()?;
    if dst[248] == 1 {
        msg!("Vault already claimed");
        return Err(ProgramError::InvalidAccountData);
    }
    dst[56..64].copy_from_slice(&now.to_le_bytes());
    msg!("Heartbeat check-in recorded");
    Ok(())
}

fn deposit(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() < 16 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let owner = next_account_info(iter)?;
    let sys_prog = next_account_info(iter)?;

    assert_owner_vault(program_id, vault, owner)?;
    if *sys_prog.key != system_program::id() {
        return Err(ProgramError::IncorrectProgramId);
    }

    let lamports = read_u64(data, 8)?;
    if lamports == 0 {
        return Err(ProgramError::InvalidArgument);
    }
    {
        let dst = vault.try_borrow_data()?;
        if dst[248] == 1 {
            return Err(ProgramError::InvalidAccountData);
        }
    }

    invoke(
        &system_instruction::transfer(owner.key, vault.key, lamports),
        &[owner.clone(), vault.clone(), sys_prog.clone()],
    )?;

    let now = Clock::get()?.unix_timestamp;
    let mut dst = vault.try_borrow_mut_data()?;
    dst[56..64].copy_from_slice(&now.to_le_bytes());
    Ok(())
}

fn withdraw(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() < 16 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let owner = next_account_info(iter)?;
    assert_owner_vault(program_id, vault, owner)?;

    let lamports = read_u64(data, 8)?;
    if lamports == 0 {
        return Err(ProgramError::InvalidArgument);
    }

    let rent_min = Rent::get()?.minimum_balance(VAULT_SPACE);
    let current = vault.lamports();
    if lamports > current.saturating_sub(rent_min) {
        return Err(ProgramError::InsufficientFunds);
    }

    {
        let mut dst = vault.try_borrow_mut_data()?;
        if dst[248] == 1 {
            return Err(ProgramError::InvalidAccountData);
        }
        let now = Clock::get()?.unix_timestamp;
        dst[56..64].copy_from_slice(&now.to_le_bytes());
    }

    **vault.try_borrow_mut_lamports()? = current
        .checked_sub(lamports)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    **owner.try_borrow_mut_lamports()? = owner
        .lamports()
        .checked_add(lamports)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    Ok(())
}

fn claim_inheritance(program_id: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let heir = next_account_info(iter)?;

    if !heir.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if !vault.is_writable || !heir.is_writable {
        return Err(ProgramError::InvalidAccountData);
    }
    assert_vault_initialized(vault, program_id)?;

    let now = Clock::get()?.unix_timestamp;
    let rent_min = Rent::get()?.minimum_balance(VAULT_SPACE);
    let current_lamports = vault.lamports();

    let payout: u64;
    {
        let mut dst = vault.try_borrow_mut_data()?;
        let stored_owner = Pubkey::new_from_array(
            dst[8..40]
                .try_into()
                .map_err(|_| ProgramError::InvalidAccountData)?,
        );
        let bump = dst[249];
        let expected =
            Pubkey::create_program_address(&[b"vault", stored_owner.as_ref(), &[bump]], program_id)?;
        if expected != *vault.key {
            return Err(ProgramError::InvalidSeeds);
        }

        let interval_secs = read_i64(&dst, 40)?;
        let grace_secs = read_i64(&dst, 48)?;
        let last_checkin = read_i64(&dst, 56)?;
        let deadline = last_checkin
            .checked_add(interval_secs)
            .ok_or(ProgramError::ArithmeticOverflow)?
            .checked_add(grace_secs)
            .ok_or(ProgramError::ArithmeticOverflow)?;

        if now <= deadline {
            msg!("Vault owner is still active");
            return Err(ProgramError::Custom(100));
        }

        let count = (dst[64] as usize).min(MAX_HEIRS);
        let mut matched_idx: Option<usize> = None;
        for i in 0..count {
            let start = 65 + i * 32;
            let h_pk = Pubkey::new_from_array(
                dst[start..start + 32]
                    .try_into()
                    .map_err(|_| ProgramError::InvalidAccountData)?,
            );
            if h_pk == *heir.key {
                matched_idx = Some(i);
                break;
            }
        }
        let idx = matched_idx.ok_or(ProgramError::Custom(101))?;
        if dst[235 + idx] == 1 {
            msg!("Heir already claimed");
            return Err(ProgramError::Custom(102));
        }

        if dst[248] == 0 {
            let distributable = current_lamports.saturating_sub(rent_min);
            dst[240..248].copy_from_slice(&distributable.to_le_bytes());
            dst[248] = 1;
        }

        let distributable = read_u64(&dst, 240)?;
        let bps = read_u16(&dst, 225 + idx * 2)?;
        let raw_payout = ((distributable as u128)
            .checked_mul(bps as u128)
            .ok_or(ProgramError::ArithmeticOverflow)?
            / 10_000u128) as u64;
        payout = raw_payout.min(current_lamports.saturating_sub(rent_min));
        dst[235 + idx] = 1;
    }

    if payout > 0 {
        **vault.try_borrow_mut_lamports()? = current_lamports
            .checked_sub(payout)
            .ok_or(ProgramError::ArithmeticOverflow)?;
        **heir.try_borrow_mut_lamports()? = heir
            .lamports()
            .checked_add(payout)
            .ok_or(ProgramError::ArithmeticOverflow)?;
    }

    msg!("Inheritance claimed");
    Ok(())
}

fn close_vault(program_id: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let iter = &mut accounts.iter();
    let vault = next_account_info(iter)?;
    let owner = next_account_info(iter)?;
    assert_owner_vault(program_id, vault, owner)?;

    let lamports = vault.lamports();
    **vault.try_borrow_mut_lamports()? = 0;
    **owner.try_borrow_mut_lamports()? = owner
        .lamports()
        .checked_add(lamports)
        .ok_or(ProgramError::ArithmeticOverflow)?;

    {
        let mut dst = vault.try_borrow_mut_data()?;
        dst.fill(0);
    }
    vault.realloc(0, false)?;
    vault.assign(&system_program::id());
    msg!("Vault closed");
    Ok(())
}
