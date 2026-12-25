export const validate = (schema) => (req, res, next) => {
  try {
    const validated = schema.parse(req.body);
    req.body = validated;
    next();
  } catch (error) {
    const errorDetails = error.errors?.map(err => `${err.path.join('.')}: ${err.message}`).join(', ') || error.message;
    return res.status(400).json({
      success: false,
      message: errorDetails,
      data: null,
      error: 'VALIDATION_ERROR'
    });
  }
};
