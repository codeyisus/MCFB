import { findDocuments } from "../configs/mongo-config.mjs";

export async function getUserDataAction(req, res) {
  const actualYear = `year_${new Date().getFullYear()}`;
  const actualMonth = `month_${new Date().getMonth() + 1}`;

  try {
    const { userID } = req.body;

    // Validar campo requerido
    if (!userID) {
      return res.status(400).json({
        success: false,
        message: "userID es requerido",
        code: "MISSING_USER_ID",
      });
    }

    // Buscar el usuario en la base de datos
    const result = await findDocuments({
      collectionName: "Users",
      documentID: userID,
    });

    if (!result.success) {
      return res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
        code: "USER_NOT_FOUND",
      });
    }

    // Devolver datos del usuario (excluyendo información sensible si es necesario)
    const userData = { ...result.data };
    delete userData.password;

    const docsData = userData[actualYear];
    const documentsArray = [];

    // Validar si existe docsData y tiene la propiedad bills
    if (!docsData || !docsData[actualMonth] || !docsData[actualMonth].bills) {
      return res.json({
        success: true,
        message: "Datos de usuario cargados correctamente",
        data: userData,
        docs: [], // Devolver array vacío si no hay documentos
      });
    }

    // Recorrer los documentos dentro del mes actual
    for (const [docId, docInfo] of Object.entries(
      docsData[actualMonth].bills
    )) {
      documentsArray.push(
        findDocuments({ collectionName: "Bills", documentID: docId })
      );
    }

    // Esperar a que todas las promesas se resuelvan
    const docsResults = await Promise.all(documentsArray);

    return res.json({
      success: true,
      message: "Datos de usuario cargados correctamente",
      data: userData,
      docs: docsResults, // Enviar los resultados resueltos
    });
  } catch (error) {
    console.error("Error en getUserDataAction:", error);
    return res.status(500).json({
      success: false,
      message: "Error en el servidor",
      code: "SERVER_ERROR",
      details:
        process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
}
