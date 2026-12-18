import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function deleteAgency(req, res) {
  try {
    let agencyId;

    if (req.body.agencyData && req.body.agencyData.agencyId) {
      agencyId = req.body.agencyData.agencyId;
    } else if (req.body.idList) {
      agencyId = req.body.idList;
    } else {
      return res.status(400).json({
        success: false,
        message: "ID de agencia es requerido",
      });
    }

    const collectionName = req.body.collection || "Agencies";

    if (!agencyId) {
      return res.status(400).json({
        success: false,
        message: "ID de agencia es requerido",
      });
    }

    const database = await getDatabase();
    const agenciesCollection = database.collection("Agencies");
    const idListCollection = database.collection("ID_List");

    let objectId;
    try {
      objectId = new ObjectId(agencyId);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "ID de agencia inválido",
      });
    }

    const agencyToDelete = await agenciesCollection.findOne({ _id: objectId });

    if (!agencyToDelete) {
      return res.status(404).json({
        success: false,
        message: "Agencia no encontrada",
      });
    }

    const agencyName = agencyToDelete.agency_name;

    const result = await agenciesCollection.deleteOne({ _id: objectId });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Agencia no encontrada",
      });
    }

    try {
      const idListFilter = { collection_name: collectionName };
      const removeOperation = {
        $unset: {
          [`ids.${agencyName}`]: "",
        },
      };

      const idListResult = await idListCollection.updateOne(
        idListFilter,
        removeOperation
      );

      console.log("Agencia eliminada de ID_List:", {
        agencyName: agencyName,
        matchedCount: idListResult.matchedCount,
        modifiedCount: idListResult.modifiedCount,
      });
    } catch (idListError) {
      console.error("Error al eliminar agencia de ID_List:", idListError);
    }

    res.status(200).json({
      success: true,
      message: "Agencia eliminada correctamente",
      data: {
        deletedCount: result.deletedCount,
        agencyName: agencyName,
      },
    });
  } catch (error) {
    console.error("Error en deleteAgency:", error);
    res.status(500).json({
      success: false,
      message: "Error al eliminar la agencia",
      error: error.message,
    });
  }
}
