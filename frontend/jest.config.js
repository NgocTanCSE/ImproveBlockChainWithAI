/** @type {import('@jest/types').Config.InitialOptions} */
module.exports = {
  preset: undefined,
  testEnvironment: 'jsdom',
  rootDir: '.',
  roots: ['<rootDir>/src'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@components/(.*)$': '<rootDir>/src/components/$1',
    '^@lib/(.*)$': '<rootDir>/src/lib/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.(t|j)sx?$': ['babel-jest', { configFile: './babel.jest.config.js' }],
  },
  transformIgnorePatterns: [
    '/node_modules/',
    '^.+\\.bundle\\.js$',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/.next/', '/public/'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}'],
  testTimeout: 60000,
};
