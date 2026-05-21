// Compact pure JS SHA-256 implementation
function sha256(ascii: string): string {
  function rightRotate(value: number, amount: number) {
    return (value >>> amount) | (value << (32 - amount));
  }

  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words: number[] = [];
  const asciiLength = ascii.length * 8;

  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;

  const isPrime = (n: number) => {
    for (let factor = 2; factor * factor <= n; factor++) {
      if (n % factor === 0) return false;
    }
    return true;
  };

  let candidate = 2;
  while (primeCounter < 64) {
    if (isPrime(candidate)) {
      if (primeCounter < 8) {
        hash[primeCounter] = ((candidate ** 0.5) * maxWord) | 0;
      }
      k[primeCounter] = ((candidate ** (1 / 3)) * maxWord) | 0;
      primeCounter++;
    }
    candidate++;
  }

  const asciiBytes: number[] = [];
  for (let i = 0; i < ascii.length; i++) {
    asciiBytes.push(ascii.charCodeAt(i));
  }
  asciiBytes.push(0x80);

  while (asciiBytes.length % 64 !== 56) {
    asciiBytes.push(0);
  }

  for (let i = 0; i < asciiBytes.length; i += 4) {
    words.push(
      (asciiBytes[i] << 24) |
      (asciiBytes[i + 1] << 16) |
      (asciiBytes[i + 2] << 8) |
      asciiBytes[i + 3]
    );
  }

  words.push((asciiLength / maxWord) | 0);
  words.push(asciiLength | 0);

  for (let j = 0; j < words.length; j += 16) {
    const w = words.slice(j, j + 16);
    const oldHash = [...hash];

    for (let i = 0; i < 64; i++) {
      if (i >= 16) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const s0 = rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3);
        const s1 = rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }

      const a = hash[0], e = hash[4], f = hash[5], g = hash[6], h = hash[7];
      const s1_e = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1_e + ch + k[i] + (w[i] || 0)) | 0;
      const s0_a = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
      const maj = (a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]);
      const temp2 = (s0_a + maj) | 0;

      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.length = 8;
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    const hex = (hash[i] >>> 0).toString(16);
    result += '00000000'.slice(hex.length) + hex;
  }

  return result;
}

// Hex to string and bytes helper
const hexToBytes = (hex: string): number[] => {
  const bytes: number[] = [];
  for (let c = 0; c < hex.length; c += 2) {
    bytes.push(parseInt(hex.substring(c, c + 2), 16));
  }
  return bytes;
};

const bytesToHex = (bytes: number[]): string => {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    let h = bytes[i].toString(16);
    if (h.length < 2) h = '0' + h;
    hex += h;
  }
  return hex;
};

// Simple pseudo-random seed generator for salts/IVs
const generateRandomHex = (length: number): string => {
  const chars = '0123456789abcdef';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
};

// Stretch key using PBKDF2-like hash chaining
export const deriveKey = (passphrase: string, salt: string, iterations = 2000): string => {
  let key = sha256(passphrase + salt);
  for (let i = 0; i < iterations; i++) {
    key = sha256(key + salt);
  }
  return key;
};

// Encrypt payload using SHA-256 in CTR mode
export const encryptPayload = (plaintext: string, passphrase: string): string => {
  const salt = generateRandomHex(16);
  const iv = generateRandomHex(16);
  const key = deriveKey(passphrase, salt);

  const plainBytes: number[] = [];
  for (let i = 0; i < plaintext.length; i++) {
    plainBytes.push(plaintext.charCodeAt(i));
  }

  const cipherBytes: number[] = [];
  let blockIndex = 0;
  let keystreamBytes: number[] = [];

  for (let i = 0; i < plainBytes.length; i++) {
    if (i % 32 === 0) {
      // Keystream block derived from key, IV, and counter block index
      const keystreamHex = sha256(key + iv + blockIndex.toString());
      keystreamBytes = hexToBytes(keystreamHex);
      blockIndex++;
    }
    cipherBytes.push(plainBytes[i] ^ keystreamBytes[i % 32]);
  }

  const cipherHex = bytesToHex(cipherBytes);
  return `${salt}:${iv}:${cipherHex}`;
};

// Decrypt payload using SHA-256 in CTR mode
export const decryptPayload = (encryptedString: string, passphrase: string): string => {
  const parts = encryptedString.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid backup format');
  }

  const [salt, iv, cipherHex] = parts;
  const key = deriveKey(passphrase, salt);
  const cipherBytes = hexToBytes(cipherHex);

  const plainBytes: number[] = [];
  let blockIndex = 0;
  let keystreamBytes: number[] = [];

  for (let i = 0; i < cipherBytes.length; i++) {
    if (i % 32 === 0) {
      const keystreamHex = sha256(key + iv + blockIndex.toString());
      keystreamBytes = hexToBytes(keystreamHex);
      blockIndex++;
    }
    plainBytes.push(cipherBytes[i] ^ keystreamBytes[i % 32]);
  }

  let plaintext = '';
  for (let i = 0; i < plainBytes.length; i++) {
    plaintext += String.fromCharCode(plainBytes[i]);
  }

  return plaintext;
};
