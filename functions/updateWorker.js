import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function updateWorker(req, res) {
  try {
    // ✅ ACEPTAR LA ESTRUCTURA ACTUAL DEL FRONTEND
    let workerId,
      username,
      email,
      name,
      lastname,
      phone,
      address,
      service,
      can_upload_notes,
      can_upload_bill,
      in_review_notes,
      in_review_bill,
      role;

    // 1. Primero verificar la estructura del frontend (workerData.formulario)
    if (req.body.workerData && req.body.workerData.formulario) {
      const formulario = req.body.workerData.formulario;
      workerId = req.body.workerData.workerId;
      username = formulario.username;
      email = formulario.email;
      name = formulario.name;
      lastname = formulario.lastname;
      phone = formulario.phone;
      address = formulario.address;
      service = formulario.service;
      can_upload_notes = formulario.can_upload_notes || false;
      can_upload_bill = formulario.can_upload_bill || false;
      in_review_notes = formulario.in_review_notes || false;
      in_review_bill = formulario.in_review_bill || false;
      role = formulario.role || "Usuario";
    }
    // 2. Mantener compatibilidad con estructura anterior (document)
    else if (req.body.document && req.body.idList) {
      const document = req.body.document;
      workerId = req.body.idList;
      username = document.username;
      email = document.email;
      name = document.name;
      lastname = document.lastname;
      phone = document.phone;
      address = document.address;
      service = document.service;
      can_upload_notes = document.can_upload_notes || false;
      can_upload_bill = document.can_upload_bill || false;
      in_review_notes = document.in_review_notes || false;
      in_review_bill = document.in_review_bill || false;
      role = document.role || "Usuario";
    }
    // 3. Si no encuentra en ninguna estructura, devolver error
    else {
      return res.status(400).json({
        success: false,
        message:
          "Estructura de datos inválida. Se espera workerData.formulario o document con idList",
      });
    }

    // Validaciones
    if (!workerId) {
      return res.status(400).json({
        success: false,
        message: "ID de trabajador es requerido",
      });
    }

    if (!username || typeof username !== "string" || username.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El username es requerido",
      });
    }

    // Validar que el username no contenga espacios
    if (username.includes(" ")) {
      return res.status(400).json({
        success: false,
        message: "El username no puede contener espacios",
      });
    }

    if (!email || typeof email !== "string" || email.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El email es requerido",
      });
    }

    // Validar formato de email
    const emailRegex = /\S+@\S+\.\S+/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "El email no tiene un formato válido",
      });
    }

    if (!name || typeof name !== "string" || name.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El nombre es requerido",
      });
    }

    if (!lastname || typeof lastname !== "string" || lastname.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Los apellidos son requeridos",
      });
    }

    if (!phone || typeof phone !== "string" || phone.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El teléfono es requerido",
      });
    }

    if (!service || typeof service !== "string" || service.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El servicio es requerido",
      });
    }

    if (!role || typeof role !== "string" || role.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El rol es requerido",
      });
    }

    const database = await getDatabase();
    const workersCollection = database.collection("Users");
    const idListCollection = database.collection("ID_List");

    const objectId = new ObjectId(workerId);

    // PRIMERO: Obtener el usuario actual para saber el username anterior
    const currentWorker = await workersCollection.findOne({ _id: objectId });
    if (!currentWorker) {
      return res.status(404).json({
        success: false,
        message: "Trabajador no encontrado",
      });
    }

    const oldUsername = currentWorker.username;
    const usernameChanged = oldUsername !== username.trim();

    // Verificar si el nuevo username ya existe (excluyendo el actual)
    if (usernameChanged) {
      const existingWorker = await workersCollection.findOne({
        username: { $regex: new RegExp(`^${username.trim()}$`, "i") },
        _id: { $ne: objectId },
      });

      if (existingWorker) {
        return res.status(409).json({
          success: false,
          message: "Ya existe un trabajador con ese username",
        });
      }
    }

    // Verificar si el nuevo email ya existe (excluyendo el actual)
    const existingEmail = await workersCollection.findOne({
      email: { $regex: new RegExp(`^${email.trim()}$`, "i") },
      _id: { $ne: objectId },
    });

    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: "Ya existe un trabajador con ese email",
      });
    }

    // Determinar si el trabajador es supervised (si puede revisar notas o bills)
    const isSupervised = in_review_notes || in_review_bill;

    // Preparar datos de actualización
    const updateData = {
      username: username.trim(),
      email: email.trim(),
      name: name.trim(),
      lastname: lastname.trim(),
      phone: phone.trim(),
      address: address ? address.trim() : "",
      service: service.trim(),
      can_upload_notes: can_upload_notes || false,
      can_upload_bill: can_upload_bill || false,
      in_review_notes: in_review_notes || false,
      in_review_bill: in_review_bill || false,
      supervised: isSupervised,
      role: role.trim(),
      updated_at: new Date(),
    };

    // Actualizar el trabajador
    const result = await workersCollection.updateOne(
      { _id: objectId },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Trabajador no encontrado",
      });
    }

    // ACTUALIZAR ID_LIST SI EL USERNAME CAMBIÓ
    if (usernameChanged) {
      try {
        const collectionName = req.body.collection || "Users";
        const idListFilter = { collection_name: collectionName };

        // 1. Eliminar la entrada del username antiguo
        const removeOldUsername = {
          $unset: {
            [`ids.${oldUsername}`]: "",
          },
        };

        await idListCollection.updateOne(idListFilter, removeOldUsername);

        // 2. Agregar la entrada con el nuevo username
        const addNewUsername = {
          $set: {
            [`ids.${username.trim()}`]: objectId,
          },
        };

        await idListCollection.updateOne(idListFilter, addNewUsername, {
          upsert: true,
        });

        console.log(
          "✅ ID_List actualizado correctamente por cambio de username"
        );
      } catch (idListError) {
        console.error("⚠️ Error al actualizar ID_List:", idListError);
        // No fallar la operación principal, solo registrar el error
      }
    }

    res.status(200).json({
      success: true,
      message: "Trabajador actualizado correctamente",
      data: {
        matchedCount: result.matchedCount,
        modifiedCount: result.modifiedCount,
        usernameChanged: usernameChanged,
      },
    });
  } catch (error) {
    console.error("❌ Error en updateWorker:", error);
    res.status(500).json({
      success: false,
      message: "Error al actualizar el trabajador",
      error: error.message,
    });
  }
}
