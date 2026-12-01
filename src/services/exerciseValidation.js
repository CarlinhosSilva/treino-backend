export function validateLibraryExercise(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 120) {
    return 'Informe um nome válido para o exercício.'
  }
  if (body?.instructions != null && typeof body.instructions !== 'string') {
    return 'As instruções do exercício são inválidas.'
  }
  const instructions = typeof body?.instructions === 'string' ? body.instructions.trim() : ''
  if (instructions.length > 4000) {
    return 'As instruções devem ter no máximo 4000 caracteres.'
  }
  return null
}
