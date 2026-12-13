// Long-running tests (whole six-day courses, generated volume) run in `npm test` and `npm run test:full` only;
// `npm run test:fast` sets TEST_FAST and skips them.
export const slow = process.env.TEST_FAST ? 'slow: runs in npm test and test:full' : false;
