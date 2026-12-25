import { PasswordInput } from '@mantine/core';

const passwordProblem = (p) => (p.length < 8 ? 'Use at least 8 characters' : !/[a-z]/i.test(p) || !/\d/.test(p) ? 'Use both letters and numbers' : null);
/** New password typed twice. `value` is { a, b }; the form is ready when `a` passes and both match. */
export default function PasswordPair({ value, onChange, size, label = 'New password' }) {
  const bad = value.a && passwordProblem(value.a);
  return (
    <>
      <PasswordInput size={size} label={label} description="At least 8 characters, with letters and numbers" value={value.a} onChange={(e) => onChange({ ...value, a: e.currentTarget.value })} error={bad} autoComplete="new-password" required />
      <PasswordInput size={size} label="Type it again" value={value.b} onChange={(e) => onChange({ ...value, b: e.currentTarget.value })} error={value.b && value.b !== value.a ? 'The two passwords are different' : null} autoComplete="new-password" required />
    </>
  );
}
