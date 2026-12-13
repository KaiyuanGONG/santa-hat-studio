import { CAN_RUN, OLD_BROWSER_SCRIPT } from './oldBrowser';

const canRun = new Function('return ' + CAN_RUN)() as (F: unknown, arr: unknown) => boolean;
const throwing = (e: Error) => function () { throw e; };

test('the probe: a modern browser can run the app', () => {
  expect(canRun(Function, [])).toBe(true);
});
test('the probe: only a SyntaxError means too old', () => {
  expect(canRun(throwing(new SyntaxError('Unexpected token "{"')), [])).toBe(false);
});
test('the probe: an error that is not about syntax (eval forbidden by a CSP) cannot tell, so the app starts', () => {
  expect(canRun(throwing(new EvalError('Refused to evaluate a string as JavaScript')), [])).toBe(true);
  expect(canRun(throwing(new TypeError('x')), [])).toBe(true);
  expect(canRun(function () { throw 'not an error'; }, [])).toBe(true);
});
test('the probe: syntax compiles but Array.prototype.at is missing → too old', () => {
  expect(canRun(Function, {})).toBe(false);
});
test('the script inlines the probe, keeps the link to origin + path, and labels the field in both languages', () => {
  expect(OLD_BROWSER_SCRIPT).toContain(CAN_RUN);
  expect(OLD_BROWSER_SCRIPT).toContain('location.pathname');
  expect(OLD_BROWSER_SCRIPT).not.toContain('location.hash+');
  expect(OLD_BROWSER_SCRIPT).toContain("'链接 / Link'");
  expect(() => new Function(OLD_BROWSER_SCRIPT)).not.toThrow();      // the script itself parses
});
