import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function getWorkingYears(req, res) {
  try {
    const idList = req.body.idList;

    if (!idList) {
      return res.status(400).json({
        success: false,
        message: "ID de usuario requerido",
      });
    }

    const database = await getDatabase();
    const usersCollection = database.collection("Users");

    let userId;
    try {
      userId = new ObjectId(idList);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "ID de usuario inválido",
      });
    }

    const user = await usersCollection.findOne(
      { _id: userId },
      { projection: { working_years: 1, role: 1 } }
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
    }

    let workingYears;

    // Evaluar el rol del usuario
    console.log(user.role);
    if (
      user.role === "SuperAdmin" ||
      user.role === "Administrador" ||
      user.role === "Sudo"
    ) {
      // Generar arreglo de años desde 2025 hasta el año actual
      const currentYear = new Date().getFullYear();
      workingYears = [];
      for (let year = 2025; year <= currentYear; year++) {
        workingYears.push(year);
      }
    } else {
      // Usar los working_years del usuario
      workingYears = user.working_years || [];
    }

    res.status(200).json({
      success: true,
      message: "Años de trabajo obtenidos correctamente",
      data: {
        working_years: workingYears,
      },
    });
  } catch (error) {
    console.error("Error en getWorkingYears:", error);
    res.status(500).json({
      success: false,
      message: "Error al obtener los años de trabajo",
      error: error.message,
    });
  }
}
