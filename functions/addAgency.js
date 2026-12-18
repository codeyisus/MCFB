import { getDatabase } from "../configs/mongo-config.mjs";

// ✅ FUNCIÓN AUXILIAR PARA FORMATEAR NOMBRES
const formatNameForBackend = (name) => {
  if (!name) return "";
  return name.replace(/\s+/g, "_").trim();
};

// Función para agregar una nueva agencia al sistema
export async function addAgency(req, res) {
  try {
    let agency_name;

    // Validar y obtener el nombre de la agencia desde el request
    if (
      req.body.agencyData &&
      req.body.agencyData.formulario &&
      req.body.agencyData.formulario.agencyName
    ) {
      agency_name = req.body.agencyData.formulario.agencyName;
    } else {
      return res.status(400).json({
        success: false,
        message: "Formato de datos inválido",
      });
    }

    // Validar que el nombre de la agencia sea válido
    if (
      !agency_name ||
      typeof agency_name !== "string" ||
      agency_name.trim() === ""
    ) {
      return res.status(400).json({
        success: false,
        message: "El nombre de la agencia es requerido",
      });
    }

    // ✅ MODIFICACIÓN: FORMATEAR NOMBRE PARA BACKEND
    const agencyNameForBackend = formatNameForBackend(agency_name.trim());

    const database = await getDatabase();
    const agenciesCollection = database.collection("Agencies");
    const idListCollection = database.collection("ID_List");

    // ✅ MODIFICACIÓN: Verificar si la agencia ya existe (usando nombre formateado)
    const existingAgency = await agenciesCollection.findOne({
      agency_name: { $regex: new RegExp(`^${agencyNameForBackend}$`, "i") },
    });

    if (existingAgency) {
      return res.status(409).json({
        success: false,
        message: "Ya existe una agencia con ese nombre",
      });
    }

    // ✅ MODIFICACIÓN: Insertar nueva agencia con nombre formateado
    const result = await agenciesCollection.insertOne({
      agency_name: agencyNameForBackend, // ✅ Usar nombre formateado
      created_at: new Date(),
    });

    // ✅ MODIFICACIÓN: Actualizar la lista de IDs con nombre formateado
    const collectionName = req.body.collection || "Agencies";
    const idListFilter = { collection_name: collectionName };

    await idListCollection.updateOne(
      idListFilter,
      {
        $set: {
          [`ids.${agencyNameForBackend}`]: result.insertedId, // ✅ Usar nombre formateado
        },
      },
      { upsert: true }
    );

    // Retornar respuesta exitosa
    res.status(201).json({
      success: true,
      message: "Agencia agregada correctamente",
      data: {
        insertedId: result.insertedId,
        agency_name: agencyNameForBackend, // ✅ Devolver nombre formateado
      },
    });
  } catch (error) {
    // Manejar errores generales
    res.status(500).json({
      success: false,
      message: "Error al agregar la agencia",
      error: error.message,
    });
  }
}
