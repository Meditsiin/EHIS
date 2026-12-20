import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Restrict freshly provisioned keys before writing the secret. Existing keys are operator-managed.
export function privateKeyFile(file, generate) {
  if (!existsSync(file)) {
    if (process.platform === 'win32') {
      const run = (tool, args) => execFileSync(path.join(process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows', 'System32', tool), args, { windowsHide: true, encoding: 'utf8' });
      const sid = run('whoami.exe', ['/user', '/fo', 'csv', '/nh']).match(/S-1-[\d-]+/)?.[0];
      if (!sid) throw new Error('Cannot determine the account for the key file.');
      writeFileSync(file, '', { flag: 'wx' });
      run('icacls.exe', [file, '/inheritance:r', '/grant:r', '*' + sid + ':F']);
      writeFileSync(file, generate());
    } else writeFileSync(file, generate(), { mode: 0o600, flag: 'wx' });
  }
  const key = readFileSync(file, 'utf8').trim();
  if (key.length < 32) throw new Error('A key file is empty or too short.');
  return key;
}

// Versioned, authenticated envelopes. The purpose binds a file to its name or a secret to its account.
const magic = Buffer.from('EHIS-1\n');
export function protectedStorage(secret) {
  const derive = label => createHmac('sha256', secret).update(label).digest();
  const key = derive('local encryption');
  function encrypt(purpose, data) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(purpose));
    return Buffer.concat([magic, iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  }
  function decrypt(purpose, bytes) {
    if (bytes.length < magic.length + 28 || !bytes.subarray(0, magic.length).equals(magic)) throw new Error('Unknown encrypted file format.');
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(magic.length, magic.length + 12));
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([decipher.update(bytes.subarray(magic.length + 12, -16)), decipher.final()]);
  }
  const sign = data => createHmac('sha256', derive('manifest')).update(JSON.stringify(data)).digest('hex');
  return { encrypt, decrypt, sign };
}
