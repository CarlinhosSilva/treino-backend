export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  if (error.code === '23505') {
    return res.status(409).json({ error: 'Este registro já existe.' })
  }
  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'O vídeo excede o limite de 100 MB.' })
  }
  if (error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Envie um único arquivo no campo video.' })
  }

  const status = Number.isInteger(error.statusCode)
    ? error.statusCode
    : error.type === 'entity.parse.failed'
      ? 400
      : 500
  if (status >= 500) console.error(error)
  return res.status(status).json({
    error: status >= 500
      ? 'Erro interno do servidor.'
      : status === 400 && error.type === 'entity.parse.failed'
        ? 'Corpo JSON inválido.'
        : error.message,
  })
}
