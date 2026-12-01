export function getDemoRoleValidationMessage(
  isDemoMode: boolean,
  selectedDemoRole: string | null
): string | null {
  return isDemoMode && !selectedDemoRole
    ? 'Pilih role demo sebelum melanjutkan.'
    : null;
}
