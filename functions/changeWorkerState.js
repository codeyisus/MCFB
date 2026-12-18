import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function changeWorkerState(req, res) {
  try {
    let workerId, newState, workerName;

    // ✅ ACEPTAR LA ESTRUCTURA ACTUAL DEL FRONTEND
    if (req.body.workerData) {
      ({ workerId, newState, workerName } = req.body.workerData);
    } else if (req.body.idList && req.body.status) {
      workerId = req.body.idList;
      newState = req.body.status;
    } else {
      return res.status(400).json({
        success: false,
        message:
          "Estructura de datos inválida. Se espera workerData o idList/status",
      });
    }

    if (!workerId) {
      return res.status(400).json({
        success: false,
        message: "ID de trabajador es requerido",
      });
    }

    if (!newState || !["active", "inactive"].includes(newState)) {
      return res.status(400).json({
        success: false,
        message: "Estado válido es requerido (active o inactive)",
      });
    }

    const database = await getDatabase();
    const workersCollection = database.collection("Users");

    let objectId;
    try {
      objectId = new ObjectId(workerId);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: "ID de trabajador no válido",
      });
    }

    const currentWorker = await workersCollection.findOne({ _id: objectId });
    if (!currentWorker) {
      return res.status(404).json({
        success: false,
        message: "Trabajador no encontrado",
      });
    }

    // Preparar datos de actualización
    const updateFields = {
      perfil_state: newState,
      updated_at: new Date(),
    };

    // Agregar fecha de desactivación si se está desactivando
    if (newState === "inactive") {
      updateFields.perfile_desactivate_date = new Date();
    } else if (newState === "active") {
      // Limpiar la fecha de desactivación si se está reactivando
      updateFields.perfile_desactivate_date = "";
    }

    // Mantener campos importantes existentes
    if (currentWorker.username) updateFields.username = currentWorker.username;
    if (currentWorker.role) updateFields.role = currentWorker.role;
    if (currentWorker.name) updateFields.name = currentWorker.name;
    if (currentWorker.lastname) updateFields.lastname = currentWorker.lastname;
    if (currentWorker.email) updateFields.email = currentWorker.email;
    if (currentWorker.phone) updateFields.phone = currentWorker.phone;
    if (currentWorker.address) updateFields.address = currentWorker.address;
    if (currentWorker.service) updateFields.service = currentWorker.service;
    if (currentWorker.can_upload_notes !== undefined)
      updateFields.can_upload_notes = currentWorker.can_upload_notes;

    // Mantener campos de supervisión
    if (currentWorker.supervised)
      updateFields.supervised = currentWorker.supervised;
    if (currentWorker.supervisor)
      updateFields.supervisor = currentWorker.supervisor;

    // Mantener años de trabajo
    if (currentWorker.working_years)
      updateFields.working_years = currentWorker.working_years;

    const result = await workersCollection.updateOne(
      { _id: objectId },
      { $set: updateFields }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Trabajador no encontrado",
      });
    }

    const actionMessage = newState === "active" ? "activado" : "desactivado";

    res.status(200).json({
      success: true,
      message: `Trabajador ${actionMessage} correctamente`,
      data: {
        matchedCount: result.matchedCount,
        modifiedCount: result.modifiedCount,
        previousState: currentWorker.perfil_state,
        newState,
        workerName: workerName || currentWorker.name || currentWorker.username,
      },
    });
  } catch (error) {
    console.error("❌ Error en changeWorkerState:", error);

    res.status(500).json({
      success: false,
      message: "Error al actualizar el estado del trabajador",
      error: error.message,
    });
  }
}
