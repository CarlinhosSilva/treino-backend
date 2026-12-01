import assert from 'node:assert/strict'
import test from 'node:test'
import { validatePlan } from '../src/services/planValidation.js'

const exerciseId = 'c0a80123-4567-489a-9abc-123456789abc'

function makePlan(exercise = {}) {
  return {
    title: 'Plano semanal',
    description: '',
    days: [{
      title: 'Dia A',
      exercises: [{
        libraryExerciseId: exerciseId,
        sets: 3,
        restSeconds: 60,
        ...exercise,
      }],
    }],
  }
}

test('accepts a plan referencing catalog exercises with valid sets and rest', () => {
  assert.equal(validatePlan(makePlan()), null)
})

test('accepts the minimum and maximum supported sets and rest values', () => {
  const plan = makePlan({ sets: 1, restSeconds: 0 })
  plan.days[0].exercises.push({
    libraryExerciseId: exerciseId,
    sets: 99,
    restSeconds: 3600,
  })

  assert.equal(validatePlan(plan), null)
})

test('accepts the maximum number of days and exercises per day', () => {
  const plan = makePlan()
  plan.days = Array.from({ length: 14 }, (_, dayIndex) => ({
    title: `Dia ${dayIndex + 1}`,
    exercises: Array.from({ length: 30 }, () => ({
      libraryExerciseId: exerciseId,
      sets: 3,
      restSeconds: 60,
    })),
  }))

  assert.equal(validatePlan(plan), null)
})

test('rejects plans and days outside their allowed counts', () => {
  const noDays = makePlan()
  noDays.days = []
  assert.equal(validatePlan(noDays), 'O plano precisa ter entre 1 e 14 dias.')

  const tooManyDays = makePlan()
  tooManyDays.days = Array.from({ length: 15 }, (_, dayIndex) => ({
    title: `Dia ${dayIndex + 1}`,
    exercises: [{ libraryExerciseId: exerciseId, sets: 3, restSeconds: 60 }],
  }))
  assert.equal(validatePlan(tooManyDays), 'O plano precisa ter entre 1 e 14 dias.')

  const emptyDay = makePlan()
  emptyDay.days[0].exercises = []
  assert.equal(validatePlan(emptyDay), 'O dia 1 precisa ter entre 1 e 30 exercícios.')

  const crowdedDay = makePlan()
  crowdedDay.days[0].exercises = Array.from({ length: 31 }, () => ({
    libraryExerciseId: exerciseId,
    sets: 3,
    restSeconds: 60,
  }))
  assert.equal(validatePlan(crowdedDay), 'O dia 1 precisa ter entre 1 e 30 exercícios.')
})

test('requires a valid catalog exercise UUID', () => {
  assert.equal(
    validatePlan(makePlan({ libraryExerciseId: '' })),
    'Selecione um exercício cadastrado para cada item do treino.',
  )
  assert.equal(
    validatePlan(makePlan({ libraryExerciseId: 'not-a-uuid' })),
    'Selecione um exercício cadastrado para cada item do treino.',
  )
})

test('rejects sets outside the allowed integer range', () => {
  for (const sets of [0, 100, 1.5]) {
    assert.equal(
      validatePlan(makePlan({ sets })),
      'As séries devem ser um número entre 1 e 99.',
    )
  }
})

test('rejects rest outside the allowed integer range', () => {
  for (const restSeconds of [-1, 3601, 1.5]) {
    assert.equal(
      validatePlan(makePlan({ restSeconds })),
      'O descanso deve ser um número entre 0 e 3600 segundos.',
    )
  }
})

test('returns validation errors for malformed days and exercises instead of throwing', () => {
  const plan = makePlan()
  plan.days[0] = null
  assert.equal(validatePlan(plan), 'Informe um nome válido para o dia 1.')

  const invalidExercisePlan = makePlan()
  invalidExercisePlan.days[0].exercises[0] = null
  assert.equal(
    validatePlan(invalidExercisePlan),
    'Selecione um exercício cadastrado para cada item do treino.',
  )
})
