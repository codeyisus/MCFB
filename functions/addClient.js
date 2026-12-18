import { getDatabase } from "../configs/mongo-config.mjs";

// Función principal para agregar un nuevo cliente al sistema
export async function addClient(req, res) {
  try {
    let name, area, agencies, companies;

    // Procesar datos del request según diferentes estructuras soportadas
    if (req.body.clientData && req.body.clientData.formulario) {
      const formulario = req.body.clientData.formulario;
      name = formulario.clientName;
      area = formulario.area;
      agencies = formulario.agencies || [];
      companies = formulario.companies || [];
    } else if (req.body.document) {
      const document = req.body.document;
      name = document.name;
      area = document.area;
      agencies = document.agency || [];
      companies = document.companies || [];
    } else {
      return res.status(400).json({
        success: false,
        message: "Estructura de datos inválida",
      });
    }

    // Validaciones básicas de campos requeridos
    if (!name || typeof name !== "string" || name.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El nombre del cliente es requerido",
      });
    }

    if (!area || typeof area !== "string" || area.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El área del cliente es requerida",
      });
    }

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");
    const idListCollection = database.collection("ID_List");

    // Normalizar nombre para consistencia en la base de datos
    const normalizedName = name.trim().replace(/\s+/g, "_");

    // Verificar si el cliente ya existe para evitar duplicados
    const existingClient = await clientsCollection.findOne({
      name: { $regex: new RegExp(`^${normalizedName}$`, "i") },
    });

    if (existingClient) {
      return res.status(409).json({
        success: false,
        message: "Ya existe un cliente con ese nombre",
      });
    }

    // Preparar objeto cliente con datos normalizados
    const newClient = {
      name: normalizedName,
      area: area.trim(),
      agencies: Array.isArray(agencies)
        ? agencies.map((agency) => agency.trim()).filter((agency) => agency)
        : [],
      companies: Array.isArray(companies)
        ? companies
            .map((company) => company.trim())
            .filter((company) => company)
        : [],
      perfil_state: "active",
      fund: 0,
      need_recalculate: false,
      created_at: new Date(),
      updated_at: new Date(),
    };

    // Insertar nuevo cliente en la base de datos
    const result = await clientsCollection.insertOne(newClient);

    // Registrar cliente en la colección de IDs para referencias futuras
    const collectionName = req.body.collection || "Clients";
    const idListFilter = { collection_name: collectionName };

    await idListCollection.updateOne(
      idListFilter,
      {
        $set: {
          [`ids.${normalizedName}`]: result.insertedId,
        },
      },
      { upsert: true }
    );

    // Retornar respuesta exitosa con datos del cliente creado
    res.status(201).json({
      success: true,
      message: "Cliente creado correctamente",
      data: {
        insertedId: result.insertedId,
        ...newClient,
      },
    });
  } catch (error) {
    // Manejo de errores generales del servidor
    res.status(500).json({
      success: false,
      message: "Error al crear el cliente",
      error: error.message,
    });
  }
}
