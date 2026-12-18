import { getDatabase } from "../configs/mongo-config.mjs";
import bcrypt from "bcryptjs";

export async function addWorker(req, res) {
  console.log(req.acttion);
  try {
    // ✅ ACEPTAR LA ESTRUCTURA ACTUAL DEL FRONTEND
    let username,
      email,
      name,
      lastname,
      phone,
      address,
      service,
      can_upload_bill,
      can_upload_notes,
      in_review_notes,
      in_review_bill;

    // 1. Primero verificar la estructura del frontend (workerData.formulario)
    if (req.body.workerData && req.body.workerData.formulario) {
      const formulario = req.body.workerData.formulario;
      username = formulario.username;
      email = formulario.email;
      name = formulario.name;
      lastname = formulario.lastname;
      phone = formulario.phone;
      address = formulario.address;
      service = formulario.service;
      can_upload_bill = formulario.can_upload_bill || false;
      can_upload_notes = formulario.can_upload_notes || false;
      in_review_notes = formulario.in_review_notes || false;
      in_review_bill = formulario.in_review_bill || false;
    }
    // 2. Mantener compatibilidad con estructura anterior (document)
    else if (req.body.document) {
      const document = req.body.document;
      username = document.username;
      email = document.email;
      name = document.name;
      lastname = document.lastname;
      phone = document.phone;
      address = document.address;
      service = document.service;
      can_upload_bill = document.can_upload_bill || false;
      can_upload_notes = document.can_upload_notes || false;
      in_review_notes = document.in_review_notes || false;
      in_review_bill = document.in_review_bill || false;
    }
    // 3. Si no encuentra en ninguna estructura, devolver error
    else {
      return res.status(400).json({
        success: false,
        message:
          "Estructura de datos inválida. Se espera workerData.formulario o document",
      });
    }

    // Validaciones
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

    const database = await getDatabase();
    const workersCollection = database.collection("Users");
    const idListCollection = database.collection("ID_List");

    // Verificar si el username ya existe (case-insensitive)
    const existingWorker = await workersCollection.findOne({
      username: { $regex: new RegExp(`^${username.trim()}$`, "i") },
    });

    if (existingWorker) {
      return res.status(409).json({
        success: false,
        message: "Ya existe un trabajador con ese username",
      });
    }

    // Verificar si el email ya existe (case-insensitive)
    const existingEmail = await workersCollection.findOne({
      email: { $regex: new RegExp(`^${email.trim()}$`, "i") },
    });

    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: "Ya existe un trabajador con ese email",
      });
    }

    // Generar password por defecto (username + "123")
    const defaultPassword = username.trim() + "123";

    // Hashear la contraseña
    const hashedPassword = await bcrypt.hash(defaultPassword, 12);

    // Determinar si el trabajador es supervised (si puede revisar notas o bills)
    const isSupervised = in_review_notes || in_review_bill;

    // Preparar los datos para insertar
    const newWorker = {
      username: username.trim(),
      password: hashedPassword,
      role: "Usuario", // Rol por defecto
      perfil_state: "active", // Estado activo por defecto
      name: name.trim(),
      lastname: lastname.trim(),
      email: email.trim(),
      phone: phone.trim(),
      address: address ? address.trim() : "",
      service: service.trim(),
      // Nuevos campos de permisos
      can_upload_bill: can_upload_bill || false,
      can_upload_notes: can_upload_notes || false,
      in_review_notes: in_review_notes || false,
      in_review_bill: in_review_bill || false,
      // Campo supervised se establece automáticamente según los permisos de revisión
      supervised: isSupervised,
      working_years: [new Date().getFullYear().toString()], // Año actual
      created_at: new Date(),
      updated_at: new Date(),
    };

    // Insertar el nuevo trabajador
    const result = await workersCollection.insertOne(newWorker);

    // AGREGAR A ID_LIST
    try {
      const collectionName = req.body.collection || "Users";
      const idListFilter = { collection_name: collectionName };

      await idListCollection.updateOne(
        idListFilter,
        {
          $set: {
            [`ids.${username.trim()}`]: result.insertedId,
          },
        },
        { upsert: true }
      );

      console.log("✅ Trabajador agregado a ID_List correctamente");
    } catch (idListError) {
      console.error("⚠️ Error al agregar trabajador a ID_List:", idListError);
      // No fallar la operación principal si hay error con ID_List
    }

    // No devolver la contraseña en la respuesta
    const { password: _, ...workerWithoutPassword } = newWorker;

    res.status(201).json({
      success: true,
      message: "Trabajador creado correctamente",
      data: {
        insertedId: result.insertedId,
        ...workerWithoutPassword,
      },
    });
  } catch (error) {
    console.error("❌ Error en addWorker:", error);

    res.status(500).json({
      success: false,
      message: "Error al crear el trabajador",
      error: error.message,
    });
  }
}
