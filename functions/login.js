import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { consultID, findDocuments } from "../configs/mongo-config.mjs";

export async function loginAction(req, res) {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Usuario y contraseña son requeridos",
        code: "MISSING_CREDENTIALS",
      });
    }

    const documentID = await consultID("Users", username);

    if (!documentID.success) {
      return res.status(401).json({
        success: false,
        message: "Credenciales incorrectas",
        code: "INVALID_CREDENTIALS",
      });
    }

    const result = await findDocuments({
      collectionName: "Users",
      documentID: documentID.data,
    });

    if (!result.success) {
      return res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
        code: "USER_NOT_FOUND",
      });
    }

    // ✅ NUEVA VERIFICACIÓN: Estado del perfil
    if (result.data.perfil_state !== "active") {
      return res.status(403).json({
        success: false,
        message: "Cuenta desactivada. Contacte al administrador.",
        code: "ACCOUNT_INACTIVE",
      });
    }

    // ✅ Verificación de contraseña
    const isPasswordValid = await bcrypt.compare(
      password,
      result.data.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Usuario o contraseña incorrectos",
        code: "INVALID_CREDENTIALS",
      });
    }

    // ✅ NUEVA FUNCIONALIDAD: Convertir "root" a "SuperAdmin"
    const normalizeRole = (role) => {
      if (role === "root") {
        return "SuperAdmin";
      }
      return role;
    };

    const normalizedRole = normalizeRole(result.data.role);

    const token = jwt.sign(
      { userId: result.data._id },
      process.env.JWT_SECRET,
      { expiresIn: "5M" }
    );

    return res.json({
      success: true,
      message: "Autenticación exitosa",
      data: {
        id: result.data._id,
        token: token,
        username: result.data.username,
        role: normalizedRole, // ✅ Usar el rol normalizado
        perfil_state: result.data.perfil_state,
      },
    });
  } catch (error) {
    console.error("Error en el login:", error);
    return res.status(500).json({
      success: false,
      message: "Error en el servidor",
      code: "SERVER_ERROR",
      details:
        process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
}
