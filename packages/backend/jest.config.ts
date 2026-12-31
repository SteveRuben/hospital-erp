// Jest runs tests in a sandbox where assigning process.env.TZ at runtime
// (what config/timezone.ts does in production) does not reach the date
// engine. Set the hospital zone here, before the test workers start, so
// tests see what the server sees whatever the machine's zone (CI is UTC).
process.env.TZ = process.env.HOSPITAL_TZ || 'Africa/Douala';

export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: { '^.+\\.tsx?$': ['ts-jest', { useESM: true }] },
  testMatch: ['**/__tests__/**/*.test.ts'],
};