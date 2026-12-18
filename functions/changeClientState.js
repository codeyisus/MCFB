import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function changeClientState(req, res) {
  try {
    let clientId, newState, clientName;

    if (req.body.clientData) {
      ({ clientId, newState, clientName } = req.body.clientData);
    } else if (req.body.idList && req.body.status) {
      clientId = req.body.idList;
      newState = req.body.status;
    } else {
      return res.status(400).json({
        success: false,
        message:
          "Estructura de datos inválida. Se espera clientData o idList/status",
      });
    }

    if (!clientId) {
      return res.status(400).json({
        success: false,
        message: "ID de cliente es requerido",
      });
    }

    if (!newState || !["active", "inactive"].includes(newState)) {
      return res.status(400).json({
        success: false,
        message: "Estado válido es requerido (active o inactive)",
      });
    }

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");
    const objectId = new ObjectId(clientId);

    const currentClient = await clientsCollection.findOne({ _id: objectId });
    if (!currentClient) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    const updateFields = {
      perfil_state: newState,
      updated_at: new Date(),
      perfile_desactivate_date: newState === "inactive" ? new Date() : "",
    };

    // Mantener campos existentes
    if (currentClient.debt !== undefined)
      updateFields.debt = currentClient.debt;
    if (currentClient.fund !== undefined)
      updateFields.fund = currentClient.fund;
    if (currentClient.creation_date)
      updateFields.creation_date = currentClient.creation_date;

    const result = await clientsCollection.updateOne(
      { _id: objectId },
      { $set: updateFields }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    const actionMessage = newState === "active" ? "activado" : "desactivado";

    res.status(200).json({
      success: true,
      message: `Cliente ${actionMessage} correctamente`,
      data: {
        ...result,
        previousState: currentClient.perfil_state,
        newState,
        clientName: clientName || currentClient.name,
      },
    });
  } catch (error) {
    console.error("❌ Error en changeClientState:", error);

    res.status(500).json({
      success: false,
      message: "Error al actualizar el estado del cliente",
      error: error.message,
    });
  }
}
