import { Validators, type AbstractControl, type ValidationErrors, type ValidatorFn } from '@angular/forms';

/** Mirrors the server rule: at least 8 characters, with a letter and a number (the server decides in the end). */
export function passwordValidators(): ValidatorFn[] {
  const letter = (c: AbstractControl): ValidationErrors | null => (c.value && !/[A-Za-z]/.test(c.value) ? { letter: true } : null);
  const number = (c: AbstractControl): ValidationErrors | null => (c.value && !/\d/.test(c.value) ? { number: true } : null);
  return [Validators.required, Validators.minLength(8), Validators.maxLength(72), letter, number];
}
