import assert from 'node:assert/strict'
import test from 'node:test'
import { validateLibraryExercise } from '../src/services/exerciseValidation.js'

test('accepts exercise names and trimmed instructions within the limits', () => {
  assert.equal(validateLibraryExercise({
    name: ` ${'A'.repeat(120)} `,
    instructions: '  Mantenha a postura.  ',
  }), null)
})

test('rejects blank or overlong exercise names', () => {
  assert.equal(validateLibraryExercise({ name: '   ' }), 'Informe um nome válido para o exercício.')
  assert.equal(validateLibraryExercise({ name: 'A'.repeat(121) }), 'Informe um nome válido para o exercício.')
})

test('rejects malformed or overlong exercise instructions', () => {
  assert.equal(
    validateLibraryExercise({ name: 'Agachamento', instructions: 10 }),
    'As instruções do exercício são inválidas.',
  )
  assert.equal(
    validateLibraryExercise({ name: 'Agachamento', instructions: 'A'.repeat(4001) }),
    'As instruções devem ter no máximo 4000 caracteres.',
  )
})

test('handles a missing request body as invalid input', () => {
  assert.equal(validateLibraryExercise(undefined), 'Informe um nome válido para o exercício.')
})
