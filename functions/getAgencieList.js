import { getDatabase } from "../configs/mongo-config.mjs";

export async function getAgenciesList(req, res) {
  try {
    const database = await getDatabase();
    const agenciesCollection = database.collection("Agencies");

    const agencies = await agenciesCollection.find({}).toArray();

    res.status(200).json({
      success: true,
      message: "Lista de agencias obtenida correctamente",
      data: agencies,
    });
  } catch (error) {
    console.error("Error en getAgenciesList:", error);
    res.status(500).json({
      success: false,
      message: "Error al obtener la lista de agencias",
      error: error.message,
    });
  }
}
