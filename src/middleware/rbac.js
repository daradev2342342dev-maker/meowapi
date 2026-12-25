export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
        data: null,
        error: 'UNAUTHORIZED'
      });
    }

    const userRole = req.user.role || 'customer';

    // super_admin always has access
    if (userRole === 'super_admin' || allowedRoles.includes(userRole)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: 'Access denied: insufficient permissions for this operation.',
      data: null,
      error: 'FORBIDDEN'
    });
  };
};

export const requireAdmin = requireRole('admin', 'super_admin');
export const requireStaff = requireRole('staff', 'admin', 'super_admin');
