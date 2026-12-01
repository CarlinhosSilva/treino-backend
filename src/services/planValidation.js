const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function validatePlan(body) {
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 120) {
    return 'Informe um título válido para o plano.'
  }
  if (body.description != null && typeof body.description !== 'string') {
    return 'A descrição do plano é inválida.'
  }
  if (!Array.isArray(body.days) || body.days.length < 1 || body.days.length > 14) {
    return 'O plano precisa ter entre 1 e 14 dias.'
  }

  for (const [dayIndex, day] of body.days.entries()) {
    if (
      !day
      || typeof day.title !== 'string'
      || !day.title.trim()
      || day.title.trim().length > 80
    ) {
      return `Informe um nome válido para o dia ${dayIndex + 1}.`
    }
    if (!Array.isArray(day.exercises) || day.exercises.length < 1 || day.exercises.length > 30) {
      return `O dia ${dayIndex + 1} precisa ter entre 1 e 30 exercícios.`
    }
    for (const exercise of day.exercises) {
      if (
        !exercise
        || typeof exercise.libraryExerciseId !== 'string'
        || !UUID_PATTERN.test(exercise.libraryExerciseId)
      ) {
        return 'Selecione um exercício cadastrado para cada item do treino.'
      }
      if (!Number.isInteger(exercise.sets) || exercise.sets < 1 || exercise.sets > 99) {
        return 'As séries devem ser um número entre 1 e 99.'
      }
      if (
        !Number.isInteger(exercise.restSeconds)
        || exercise.restSeconds < 0
        || exercise.restSeconds > 3600
      ) {
        return 'O descanso deve ser um número entre 0 e 3600 segundos.'
      }
    }
  }
  return null
}
