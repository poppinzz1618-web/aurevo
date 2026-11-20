#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  applicationDefault,
  deleteApp,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const EXPECTED_PROJECT_ID = 'aurevo-50fac';
const ALLOWLISTED_EMAIL = 'aurevo.admin.team@gmail.com';
const TARGET_ROLE = 'super_admin';
const CONFIRMATION_PHRASE = `${EXPECTED_PROJECT_ID}:${ALLOWLISTED_EMAIL}`;
const EXPECTED_GITHUB_REPOSITORY = 'poppinzz1618-web/aurevo';
const EXPECTED_GITHUB_REF = 'refs/heads/main';
const MAX_CLAIMS_BYTES = 1000;

function printUsage() {
  console.log(`
AUREVO One-Time Super Admin Provisioning Script (Spark-compatible)

Usage:
  node functions/scripts/provision-super-admin.mjs [options]

Options:
  --dry-run            Inspect target user and claim diff without writing (default)
  --apply              Apply custom claim after explicit interactive confirmation
  --ci-confirm         Non-interactive confirmation (accepted ONLY in main-branch GitHub Actions with matching AUREVO_CI_CONFIRM_PHRASE)
  --project=<id>       Must match ${EXPECTED_PROJECT_ID} if provided
  --email=<address>    Must match ${ALLOWLISTED_EMAIL} if provided
  -h, --help           Show this help message
`);
}

function parseArgs(argv) {
  let dryRunExplicit = false;
  let applyRequested = false;
  let ciConfirmRequested = false;
  let hasProjectArg = false;
  let hasEmailArg = false;
  let projectArg = null;
  let emailArg = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '-h' || arg === '--help') {
      printUsage();
      process.exit(0);
    } else if (arg === '--dry-run') {
      dryRunExplicit = true;
    } else if (arg === '--apply') {
      applyRequested = true;
    } else if (arg === '--ci-confirm') {
      ciConfirmRequested = true;
    } else if (arg.startsWith('--project=')) {
      if (hasProjectArg) {
        throw new Error('Duplicate --project argument is not allowed.');
      }
      hasProjectArg = true;
      projectArg = arg.slice('--project='.length).trim();
    } else if (arg === '--project') {
      if (hasProjectArg) {
        throw new Error('Duplicate --project argument is not allowed.');
      }
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --project');
      }
      hasProjectArg = true;
      projectArg = argv[++i].trim();
    } else if (arg.startsWith('--email=')) {
      if (hasEmailArg) {
        throw new Error('Duplicate --email argument is not allowed.');
      }
      hasEmailArg = true;
      emailArg = arg.slice('--email='.length).trim();
    } else if (arg === '--email') {
      if (hasEmailArg) {
        throw new Error('Duplicate --email argument is not allowed.');
      }
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --email');
      }
      hasEmailArg = true;
      emailArg = argv[++i].trim();
    } else {
      throw new Error(`Unknown or unsupported argument: ${arg}`);
    }
  }

  if (dryRunExplicit && applyRequested) {
    throw new Error('Conflicting arguments: --dry-run and --apply cannot be used together.');
  }

  return {
    isDryRun: dryRunExplicit || !applyRequested,
    ciConfirmRequested,
    projectArg,
    emailArg,
  };
}

function assertValidCiConfirmEnvironment() {
  if (process.env.GITHUB_ACTIONS !== 'true') {
    throw new Error(
      '--ci-confirm is rejected outside GitHub Actions (GITHUB_ACTIONS !== "true"). Use an interactive terminal without --ci-confirm.'
    );
  }

  if (process.env.GITHUB_REPOSITORY !== EXPECTED_GITHUB_REPOSITORY) {
    throw new Error(
      `--ci-confirm rejected: GITHUB_REPOSITORY "${process.env.GITHUB_REPOSITORY ?? 'undefined'}" does not match "${EXPECTED_GITHUB_REPOSITORY}".`
    );
  }

  if (process.env.GITHUB_REF !== EXPECTED_GITHUB_REF) {
    throw new Error(
      `--ci-confirm rejected: GITHUB_REF "${process.env.GITHUB_REF ?? 'undefined'}" does not match "${EXPECTED_GITHUB_REF}".`
    );
  }

  if (process.env.AUREVO_CI_CONFIRM_PHRASE !== CONFIRMATION_PHRASE) {
    throw new Error(
      '--ci-confirm rejected: AUREVO_CI_CONFIRM_PHRASE does not match the required confirmation phrase.'
    );
  }
}

function assertExpectedContext({ ciConfirmRequested, projectArg, emailArg }) {
  if (ciConfirmRequested) {
    assertValidCiConfirmEnvironment();
  }

  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error(
      'FIREBASE_AUTH_EMULATOR_HOST is set. Unset emulator environment variables before targeting production.'
    );
  }

  if (projectArg !== null && projectArg !== EXPECTED_PROJECT_ID) {
    throw new Error(
      `Project verification failed: --project="${projectArg}" does not match allowlisted project "${EXPECTED_PROJECT_ID}".`
    );
  }

  if (emailArg !== null && emailArg !== ALLOWLISTED_EMAIL) {
    throw new Error(
      `Email verification failed: --email="${emailArg}" does not match allowlisted email "${ALLOWLISTED_EMAIL}".`
    );
  }

  const envProjectVars = [
    'GOOGLE_CLOUD_PROJECT',
    'GCLOUD_PROJECT',
    'FIREBASE_PROJECT_ID',
  ];

  for (const key of envProjectVars) {
    const val = process.env[key]?.trim();
    if (val && val !== EXPECTED_PROJECT_ID) {
      throw new Error(
        `Environment variable ${key}="${val}" does not match expected project "${EXPECTED_PROJECT_ID}".`
      );
    }
  }

  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const firebasercPath = resolve(scriptDir, '../../.firebaserc');
  if (existsSync(firebasercPath)) {
    const parsed = JSON.parse(readFileSync(firebasercPath, 'utf8'));
    const defaultProject = parsed?.projects?.default;
    if (defaultProject && defaultProject !== EXPECTED_PROJECT_ID) {
      throw new Error(
        `.firebaserc default project "${defaultProject}" does not match expected project "${EXPECTED_PROJECT_ID}".`
      );
    }
  }
}

function inspectAndBuildClaims(rawClaims) {
  const existingClaims =
    rawClaims && typeof rawClaims === 'object' && !Array.isArray(rawClaims)
      ? { ...rawClaims }
      : {};

  const hasOwnRole = Object.prototype.hasOwnProperty.call(existingClaims, 'role');
  const currentRole = existingClaims.role;
  const isAlreadySuperAdmin = currentRole === TARGET_ROLE;
  const isEmptyRole =
    !hasOwnRole ||
    currentRole === undefined ||
    currentRole === null ||
    (typeof currentRole === 'string' && currentRole.trim() === '');

  const hasConflictingRole = !isAlreadySuperAdmin && !isEmptyRole;

  const nextClaims = {
    ...existingClaims,
    role: TARGET_ROLE,
  };

  const serializedBytes = Buffer.byteLength(JSON.stringify(nextClaims), 'utf8');
  if (!hasConflictingRole && serializedBytes > MAX_CLAIMS_BYTES) {
    throw new Error(
      `Resulting custom claims payload (${serializedBytes} bytes) exceeds Firebase Auth ${MAX_CLAIMS_BYTES}-byte limit.`
    );
  }

  return {
    existingClaims,
    currentRole,
    isAlreadySuperAdmin,
    hasConflictingRole,
    nextClaims,
    serializedBytes,
  };
}

async function promptForConfirmation() {
  if (!input.isTTY || !output.isTTY) {
    throw new Error(
      'Interactive TTY required for --apply confirmation. Re-run in an interactive terminal.'
    );
  }

  const rl = createInterface({ input, output });
  try {
    console.log('');
    console.log('CONFIRMATION REQUIRED BEFORE WRITING CUSTOM CLAIMS');
    console.log(`Type the exact confirmation phrase to proceed: ${CONFIRMATION_PHRASE}`);
    const answer = await rl.question('> ');
    return answer.trim() === CONFIRMATION_PHRASE;
  } finally {
    rl.close();
  }
}

const SUPPORTED_ADC_TYPES = new Set([
  'authorized_user',
  'service_account',
  'external_account',
  'external_account_authorized_user',
  'impersonated_service_account',
  'gdch_service_account',
]);

function validateAdcFileStructure(filePath, sourceLabel) {
  let rawContent;
  try {
    rawContent = readFileSync(filePath, 'utf8');
  } catch {
    throw new Error(
      `Unable to read ADC credentials file from ${sourceLabel}. Run "gcloud auth application-default login" (or "gcloud auth application-default login --no-launch-browser" on mobile/headless terminals) to generate valid ADC credentials.`
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(rawContent);
  } catch {
    throw new Error(
      `ADC credentials file from ${sourceLabel} is malformed (invalid JSON). Run "gcloud auth application-default login" to regenerate valid ADC credentials.`
    );
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      `ADC credentials file from ${sourceLabel} must contain a JSON object (found ${parsed === null ? 'null' : Array.isArray(parsed) ? 'array' : typeof parsed}). Run "gcloud auth application-default login" to regenerate valid ADC credentials.`
    );
  }

  const credType = typeof parsed.type === 'string' ? parsed.type.trim() : '';
  if (!credType || !SUPPORTED_ADC_TYPES.has(credType)) {
    throw new Error(
      `ADC credentials file from ${sourceLabel} has a missing or unsupported credential "type". Run "gcloud auth application-default login" to generate valid user ADC credentials.`
    );
  }

  if (credType === 'authorized_user') {
    const requiredKeys = ['client_id', 'client_secret', 'refresh_token'];
    const hasAllKeys = requiredKeys.every(
      (key) => typeof parsed[key] === 'string' && parsed[key].trim().length > 0
    );
    if (!hasAllKeys) {
      throw new Error(
        `ADC "authorized_user" credentials file from ${sourceLabel} is missing required OAuth fields. Re-run "gcloud auth application-default login" to refresh credentials.`
      );
    }
  }

  if (credType === 'service_account') {
    const hasRequiredKeys =
      typeof parsed.client_email === 'string' &&
      parsed.client_email.trim().length > 0 &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.trim().length > 0;
    if (!hasRequiredKeys) {
      throw new Error(
        `ADC "service_account" credentials file from ${sourceLabel} is incomplete or malformed. Unset GOOGLE_APPLICATION_CREDENTIALS and run "gcloud auth application-default login".`
      );
    }
  }

  return credType;
}

function preflightAdcCredentials() {
  const rawGacEnv = process.env.GOOGLE_APPLICATION_CREDENTIALS;

  if (rawGacEnv !== undefined) {
    const trimmedPath = rawGacEnv.trim();
    if (!trimmedPath) {
      throw new Error(
        'GOOGLE_APPLICATION_CREDENTIALS is set to an empty value. Unset it ("unset GOOGLE_APPLICATION_CREDENTIALS") and run "gcloud auth application-default login" first.'
      );
    }

    if (!existsSync(trimmedPath)) {
      throw new Error(
        'GOOGLE_APPLICATION_CREDENTIALS is set, but the referenced file does not exist. Unset GOOGLE_APPLICATION_CREDENTIALS ("unset GOOGLE_APPLICATION_CREDENTIALS") and run "gcloud auth application-default login" first.'
      );
    }

    let isFile = false;
    try {
      isFile = statSync(trimmedPath).isFile();
    } catch {
      isFile = false;
    }

    if (!isFile) {
      throw new Error(
        'GOOGLE_APPLICATION_CREDENTIALS must point to a regular JSON file. Unset it and run "gcloud auth application-default login" first.'
      );
    }

    const credType = validateAdcFileStructure(trimmedPath, 'GOOGLE_APPLICATION_CREDENTIALS');
    console.log(
      `ADC Preflight      : valid JSON structure (source: GOOGLE_APPLICATION_CREDENTIALS, type: ${credType})`
    );
    return;
  }

  const standardAdcPath = resolve(
    homedir(),
    '.config',
    'gcloud',
    'application_default_credentials.json'
  );

  if (!existsSync(standardAdcPath)) {
    // Cloud Shell and other Google-managed runtimes can provide ADC through
    // the metadata server without a local application_default_credentials.json.
    // Defer credential discovery to google-auth-library's applicationDefault()
    // and the access-token preflight below instead of forcing an interactive login.
    console.log(
      'ADC Preflight      : no local ADC file; checking environment/metadata credentials through Google Auth'
    );
    return;
  }

  let isStandardFile = false;
  try {
    isStandardFile = statSync(standardAdcPath).isFile();
  } catch {
    isStandardFile = false;
  }

  if (!isStandardFile) {
    throw new Error(
      'Standard ADC path (~/.config/gcloud/application_default_credentials.json) is not a regular file. Run "gcloud auth application-default login" to generate valid ADC credentials.'
    );
  }

  const credType = validateAdcFileStructure(
    standardAdcPath,
    '~/.config/gcloud/application_default_credentials.json'
  );
  console.log(
    `ADC Preflight      : valid JSON structure (source: ~/.config/gcloud/application_default_credentials.json, type: ${credType})`
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertExpectedContext(options);
  preflightAdcCredentials();

  const credential = applicationDefault();

  try {
    await credential.getAccessToken();
  } catch (err) {
    throw new Error(
      `Application Default Credentials (ADC) are not active or valid. Run "gcloud auth application-default login" first. (${err instanceof Error ? err.message : String(err)})`
    );
  }

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential,
          projectId: EXPECTED_PROJECT_ID,
        });

  try {
    if (app.options.projectId !== EXPECTED_PROJECT_ID) {
      throw new Error(
        `Initialized Firebase app projectId "${app.options.projectId}" does not match "${EXPECTED_PROJECT_ID}".`
      );
    }

    const auth = getAuth(app);

    let user;
    try {
      user = await auth.getUserByEmail(ALLOWLISTED_EMAIL);
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? err.code : '';
      if (code === 'auth/user-not-found') {
        throw new Error(
          `Existing Firebase Auth user "${ALLOWLISTED_EMAIL}" was not found in project "${EXPECTED_PROJECT_ID}". Create the account in Firebase Console -> Authentication before running this script.`
        );
      }
      throw err;
    }

    if (user.email !== ALLOWLISTED_EMAIL) {
      throw new Error(
        `Retrieved user email "${user.email ?? 'undefined'}" does not strictly match "${ALLOWLISTED_EMAIL}". Aborting.`
      );
    }

    if (user.disabled) {
      throw new Error(
        `Target user "${user.uid}" is disabled in Firebase Auth. Refusing to assign "${TARGET_ROLE}".`
      );
    }

    const {
      existingClaims,
      currentRole,
      isAlreadySuperAdmin,
      hasConflictingRole,
      nextClaims,
      serializedBytes,
    } = inspectAndBuildClaims(user.customClaims);

    console.log('============================================================');
    console.log('AUREVO Super Admin Provisioning Summary');
    console.log('============================================================');
    console.log(`Mode               : ${options.isDryRun ? 'DRY-RUN (read-only)' : 'APPLY'}`);
    console.log(`Firebase Project   : ${EXPECTED_PROJECT_ID}`);
    console.log(`Auth UID           : ${user.uid}`);
    console.log(`Email              : ${user.email}`);
    console.log(`Email Verified     : ${String(user.emailVerified)}`);
    console.log(`Disabled           : ${String(user.disabled)}`);
    console.log(`Existing Claims    : ${JSON.stringify(existingClaims)}`);
    if (!hasConflictingRole) {
      console.log(`Proposed Claims    : ${JSON.stringify(nextClaims)} (${serializedBytes} bytes)`);
    }
    console.log('============================================================');

    if (hasConflictingRole) {
      throw new Error(
        `User already has a non-empty role claim (${JSON.stringify(currentRole)}) other than "${TARGET_ROLE}". Aborting without making any changes; manual review is required.`
      );
    }

    if (isAlreadySuperAdmin) {
      console.log(`No write necessary: user already has role "${TARGET_ROLE}".`);
      return;
    }

    if (!user.emailVerified) {
      console.warn(
        'WARNING: user.emailVerified is false. Consider verifying the email in Firebase Auth.'
      );
    }

    if (options.isDryRun) {
      console.log('DRY-RUN COMPLETE: No changes were written to Firebase Auth.');
      console.log('Re-run with "--apply" when ready to assign the custom claim.');
      return;
    }

    let confirmed = false;
    if (options.ciConfirmRequested) {
      assertValidCiConfirmEnvironment();
      confirmed = true;
      console.log('CI Confirmation    : verified GitHub Actions main-branch context and confirmation phrase.');
    } else {
      confirmed = await promptForConfirmation();
    }

    if (!confirmed) {
      console.log('Aborted by operator. No changes were written.');
      process.exitCode = 1;
      return;
    }

    // Re-fetch latest user state and re-verify invariants immediately prior to write
    const latestUser = await auth.getUser(user.uid);

    if (app.options.projectId !== EXPECTED_PROJECT_ID) {
      throw new Error(
        `Pre-write check failed: projectId "${app.options.projectId}" does not match "${EXPECTED_PROJECT_ID}". Aborting.`
      );
    }

    if (latestUser.uid !== user.uid) {
      throw new Error(
        `Pre-write check failed: retrieved UID "${latestUser.uid}" does not match "${user.uid}". Aborting.`
      );
    }

    if (latestUser.email !== ALLOWLISTED_EMAIL) {
      throw new Error(
        `Pre-write check failed: latest user email "${latestUser.email ?? 'undefined'}" does not strictly match "${ALLOWLISTED_EMAIL}". Aborting.`
      );
    }

    if (latestUser.disabled) {
      throw new Error(
        `Pre-write check failed: target user "${latestUser.uid}" is now disabled in Firebase Auth. Aborting.`
      );
    }

    const latestClaimsCheck = inspectAndBuildClaims(latestUser.customClaims);

    if (latestClaimsCheck.hasConflictingRole) {
      throw new Error(
        `Pre-write check failed: latest user record has a non-empty role claim (${JSON.stringify(latestClaimsCheck.currentRole)}) other than "${TARGET_ROLE}". Aborting without writing; manual review is required.`
      );
    }

    if (latestClaimsCheck.isAlreadySuperAdmin) {
      console.log(`No write necessary: user already has role "${TARGET_ROLE}".`);
      return;
    }

    if (latestClaimsCheck.serializedBytes > MAX_CLAIMS_BYTES) {
      throw new Error(
        `Pre-write check failed: custom claims payload (${latestClaimsCheck.serializedBytes} bytes) exceeds ${MAX_CLAIMS_BYTES}-byte limit.`
      );
    }

    await auth.setCustomUserClaims(latestUser.uid, latestClaimsCheck.nextClaims);

    const verifiedUser = await auth.getUser(latestUser.uid);
    console.log('SUCCESS: Custom claims updated.');
    console.log(`Verified Claims    : ${JSON.stringify(verifiedUser.customClaims ?? {})}`);
    console.log(
      'Note: If the user is already signed in, they must sign out and sign back in (or refresh ID token) to pick up the new claim.'
    );
  } finally {
    await deleteApp(app).catch(() => {});
  }
}

main().catch((err) => {
  console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});