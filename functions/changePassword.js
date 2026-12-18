import bcrypt from "bcryptjs";
import { addFieldData } from "../configs/mongo-config.mjs";

// ✅ Función de validación DEFINIDA y EXPORTADA correctamente
function validatePasswordStrength(password) {
  const minLength = 6;
  const hasUpperCase = /[A-Z]/.test(password);
  const hasLowerCase = /[a-z]/.test(password);
  const hasNumbers = /\d/.test(password);
  const hasSpecialChar = /[!@#$%^&*(),.?":{}|<>]/.test(password);

  if (password.length < minLength) {
    return {
      valid: false,
      message: `La contraseña debe tener al menos ${minLength} caracteres`,
    };
  }

  const strengthScore = [
    hasUpperCase,
    hasLowerCase,
    hasNumbers,
    hasSpecialChar,
  ].filter(Boolean).length;

  if (strengthScore < 2) {
    return {
      valid: false,
      message:
        "La contraseña es muy débil. Incluye mayúsculas, números o símbolos",
    };
  }

  return { valid: true };
}

export async function changePasswordAction(req, res) {
  try {
    const { userID, newPassword } = req.body;

    if (!userID || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "userID y newPassword son requeridos",
        code: "MISSING_FIELDS",
      });
    }

    // ✅ Ahora validatePasswordStrength está definida
    const passwordValidation = validatePasswordStrength(newPassword);
    if (!passwordValidation.valid) {
      return res.status(400).json({
        success: false,
        message: passwordValidation.message,
        code: "WEAK_PASSWORD",
      });
    }

    // Generar el hash de la contraseña
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(newPassword, saltRounds);

    // Actualizar la contraseña en la base de datos
    const result = await addFieldData({
      collectionName: "Users",
      documentID: userID,
      field: "password",
      addData: hashedPassword,
    });

    console.log("Resultado de addFieldData:", result); // Para debug

    if (!result.success) {
      // Manejar diferentes tipos de errores
      if (result.code === "DOCUMENT_NOT_FOUND") {
        return res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
          code: "USER_NOT_FOUND",
        });
      }

      return res.status(500).json({
        success: false,
        message: result.message || "Error al actualizar la contraseña",
        code: result.code || "UPDATE_ERROR",
      });
    }

    return res.json({
      success: true,
      message: "Cambio de contraseña exitoso",
    });
  } catch (error) {
    console.error("Error al cambiar contraseña:", error);
    return res.status(500).json({
      success: false,
      message: "Error en el servidor",
      code: "SERVER_ERROR",
      details:
        process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
}
