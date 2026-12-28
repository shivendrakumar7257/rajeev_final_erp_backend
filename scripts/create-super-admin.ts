import readline from 'node:readline';
import { ZodError } from 'zod';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import {
  BootstrapAlreadyCompletedError,
  executeSuperAdminBootstrap,
  isBootstrapCompleted,
} from '../src/modules/auth/bootstrap.service.js';
import {
  organizationBootstrapSchema,
  superAdminBootstrapSchema,
} from '../src/modules/auth/bootstrap.validation.js';

function promptText(question: string, defaultValue?: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  const label = defaultValue ? `${question} [${defaultValue}]: ` : `${question}: `;
  return new Promise((resolve, reject) => {
    rl.once('SIGINT', () => {
      rl.close();
      reject(new Error('Bootstrap cancelled by user.'));
    });
    rl.question(label, (answer) => {
      rl.close();
      const trimmed = answer.trim();
      resolve(trimmed.length > 0 ? trimmed : (defaultValue ?? ''));
    });
  });
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;

    if (!stdin.isTTY) {
      reject(
        new Error('Password input requires an interactive terminal (TTY) so input can be hidden.'),
      );
      return;
    }

    stdout.write(`${question}: `);

    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';

    const cleanup = () => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk: string) => {
      // Handle multi-char paste or individual keystrokes
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          // Ctrl+C
          cleanup();
          stdout.write('\n');
          reject(new Error('Bootstrap cancelled by user.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }
        // Preserve spaces and Unicode characters in passphrases (do NOT trim)
        if (ch >= ' ' || ch.charCodeAt(0) >= 128) {
          value += ch;
        }
      }
    };

    stdin.on('data', onData);
  });
}

function printZodErrors(err: ZodError): void {
  console.error('\nValidation failed:');
  for (const issue of err.issues) {
    const field = issue.path.join('.') || 'input';
    console.error(`  - ${field}: ${issue.message}`);
  }
}

async function run(): Promise<void> {
  console.log('\n======================================================');
  console.log('  Rajeev Healthcare ERP - One-Time Super Admin Setup  ');
  console.log('======================================================\n');

  await connectDatabase();

  try {
    const alreadyDone = await isBootstrapCompleted();
    if (alreadyDone) {
      throw new BootstrapAlreadyCompletedError();
    }

    console.log('--- Super Admin Account Details ---\n');
    const fullName = await promptText('Full name');
    const email = await promptText('Email address');
    const mobile = await promptText('Mobile number (e.g. +919876543210 or 10 digits)');
    const password = await promptHidden('Password (min 15 characters, hidden)');
    const confirmPassword = await promptHidden('Confirm password (hidden)');

    const superAdminCheck = superAdminBootstrapSchema.safeParse({
      fullName,
      email,
      mobile,
      password,
      confirmPassword,
    });

    if (!superAdminCheck.success) {
      printZodErrors(superAdminCheck.error);
      process.exitCode = 1;
      return;
    }

    console.log('\n--- Organization Details ---\n');
    const name = await promptText('Organization name');
    const legalName = await promptText('Legal name (optional)');
    const orgEmail = await promptText('Organization email');
    const phone = await promptText('Organization contact number');
    const address = await promptText('Complete address');
    const city = await promptText('City');
    const state = await promptText('State');
    const country = await promptText('Country', 'India');
    const postalCode = await promptText('Postal code');
    const gstNumber = await promptText('GST number (optional)');
    const timezone = await promptText('Timezone', 'Asia/Kolkata');

    const orgCheck = organizationBootstrapSchema.safeParse({
      name,
      legalName,
      email: orgEmail,
      phone,
      address,
      city,
      state,
      country,
      postalCode,
      gstNumber,
      timezone,
    });

    if (!orgCheck.success) {
      printZodErrors(orgCheck.error);
      process.exitCode = 1;
      return;
    }

    await executeSuperAdminBootstrap({
      superAdmin: { fullName, email, mobile, password, confirmPassword },
      organization: {
        name,
        legalName,
        email: orgEmail,
        phone,
        address,
        city,
        state,
        country,
        postalCode,
        gstNumber,
        timezone,
      },
    });

    console.log('\nSuper Admin created successfully.');
    console.log('Organization initialized successfully.');
    console.log('Further Super Admin registration is disabled.\n');
  } catch (err) {
    if (err instanceof BootstrapAlreadyCompletedError) {
      console.error(`\nRejected: ${err.message}\n`);
    } else if (err instanceof ZodError) {
      printZodErrors(err);
    } else {
      console.error(
        `\nBootstrap failed: ${err instanceof Error ? err.message : 'Unexpected error'}\n`,
      );
    }
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

void run();
