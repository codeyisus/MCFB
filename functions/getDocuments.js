import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

// ✅ FUNCIÓN PARA OBTENER UN DOCUMENTO ESPECÍFICO POR ID
export async function getDocumentById(req, res) {
  try {
    const { documentId } = req.body;

    if (!documentId) {
      return res.status(400).json({
        success: false,
        message: "Se requiere el ID del documento",
      });
    }

    const database = await getDatabase();
    const documentationCollection = database.collection("Documentation");

    console.log("🔍 Buscando documento por ID:", documentId);

    // Buscar el documento por ID
    const document = await documentationCollection.findOne({
      _id: new ObjectId(documentId),
    });

    if (!document) {
      console.log("❌ Documento no encontrado con ID:", documentId);
      return res.status(404).json({
        success: false,
        message: "Documento no encontrado",
        data: null,
      });
    }

    console.log("✅ Documento encontrado:", document.name);
    console.log("📋 Campos del documento:", Object.keys(document));

    res.status(200).json({
      success: true,
      message: "Documento obtenido correctamente",
      data: document,
    });
  } catch (error) {
    console.error("Error en getDocumentById:", error);
    res.status(500).json({
      success: false,
      message: "Error al obtener el documento",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : "Error interno del servidor",
    });
  }
}

// ✅ FUNCIÓN ORIGINAL getDocuments (mantener para compatibilidad)
export async function getDocuments(req, res) {
  try {
    const { filters = {}, clientId } = req.body;

    const validatedFilters = {
      year: typeof filters.year === "string" ? filters.year.trim() : "",
      month: typeof filters.month === "string" ? filters.month.trim() : "",
      client: typeof filters.client === "string" ? filters.client.trim() : "",
      docType:
        typeof filters.docType === "string" ? filters.docType.trim() : "",
      clientId: typeof clientId === "string" ? clientId.trim() : "",
    };

    const database = await getDatabase();
    const documentationCollection = database.collection("Documentation");
    const clientsCollection = database.collection("Clients");

    let documents = [];

    // ✅ LÓGICA CUANDO SE RECIBE clientId - Buscar documentos a través de la colección Clients
    if (validatedFilters.clientId && validatedFilters.clientId !== "") {
      try {
        console.log(
          "🔍 Buscando documentos por clientId:",
          validatedFilters.clientId
        );

        // Buscar el cliente por ID
        const client = await clientsCollection.findOne({
          _id: new ObjectId(validatedFilters.clientId),
        });

        if (!client) {
          console.log(
            "❌ Cliente no encontrado con ID:",
            validatedFilters.clientId
          );
          return res.status(200).json({
            success: true,
            message: "Cliente no encontrado",
            data: [],
          });
        }

        console.log("✅ Cliente encontrado:", client.name);

        // ✅ FUNCIÓN RECURSIVA PARA BUSCAR TODOS LOS CAMPOS 'documents' EN EL CLIENTE
        const findAllDocumentIds = (obj) => {
          const documentIds = [];

          const search = (currentObj) => {
            if (!currentObj || typeof currentObj !== "object") return;

            // Si encontramos un campo llamado 'documents' que sea array
            if (currentObj.documents && Array.isArray(currentObj.documents)) {
              currentObj.documents.forEach((docId) => {
                if (ObjectId.isValid(docId)) {
                  documentIds.push(new ObjectId(docId));
                }
              });
            }

            // Buscar recursivamente en todas las propiedades
            Object.values(currentObj).forEach((value) => {
              if (value && typeof value === "object") {
                search(value);
              }
            });
          };

          search(obj);
          return documentIds;
        };

        // Extraer todos los ObjectIds de documentos del cliente
        const documentIds = findAllDocumentIds(client);

        console.log(
          `📄 IDs de documentos encontrados en cliente: ${documentIds.length}`
        );

        // Eliminar duplicados (por si acaso)
        const uniqueDocumentIds = [
          ...new Set(documentIds.map((id) => id.toString())),
        ].map((id) => new ObjectId(id));

        console.log(`📄 IDs únicos de documentos: ${uniqueDocumentIds.length}`);

        if (uniqueDocumentIds.length === 0) {
          return res.status(200).json({
            success: true,
            message: "El cliente no tiene documentos asociados",
            data: [],
          });
        }

        // Buscar los documentos en la colección Documentation
        let documentQuery = { _id: { $in: uniqueDocumentIds } };

        // Aplicar filtros adicionales si existen
        if (validatedFilters.year && validatedFilters.year !== "") {
          documentQuery.year = validatedFilters.year;
        }

        if (validatedFilters.month && validatedFilters.month !== "") {
          documentQuery.month = validatedFilters.month;
        }

        if (validatedFilters.docType && validatedFilters.docType !== "") {
          documentQuery.doc_type = validatedFilters.docType;
        }

        console.log(
          "🔍 Query para documentos:",
          JSON.stringify(documentQuery, null, 2)
        );

        // ✅ Solo seleccionar _id y name cuando se busca por clientId
        documents = await documentationCollection
          .find(documentQuery)
          .project({
            _id: 1, // Solo ID
            name: 1, // Solo nombre
            we_do_the_bill: 1,
            upload_to_sytem: 1,
          })
          .sort({
            year: -1,
            month: -1,
            upload_date: -1,
          })
          .toArray();

        console.log(
          `✅ Documentos encontrados para el cliente: ${documents.length}`
        );
        console.log("📄 Documentos devueltos (solo _id y name):", documents);
      } catch (error) {
        console.error("Error en búsqueda por clientId:", error);
        return res.status(500).json({
          success: false,
          message: "Error al buscar documentos por clientId",
          error:
            process.env.NODE_ENV === "development"
              ? error.message
              : "Error interno del servidor",
        });
      }
    } else {
      // ✅ LÓGICA ORIGINAL - Para cuando NO se recibe clientId (devuelve todos los campos)
      let query = {};

      if (validatedFilters.year && validatedFilters.year !== "") {
        query.year = validatedFilters.year;
      }

      if (validatedFilters.month && validatedFilters.month !== "") {
        query.month = validatedFilters.month;
      }

      if (validatedFilters.client && validatedFilters.client !== "") {
        query.client = { $regex: validatedFilters.client, $options: "i" };
      }

      if (validatedFilters.docType && validatedFilters.docType !== "") {
        query.doc_type = validatedFilters.docType;
      }

      console.log(
        "🔍 Query original ejecutado:",
        JSON.stringify(query, null, 2)
      );

      documents = await documentationCollection
        .find(query)
        .sort({
          year: -1,
          month: -1,
          upload_date: -1,
        })
        .toArray();

      console.log(
        `📄 Documentos encontrados (lógica original): ${documents.length}`
      );
    }

    res.status(200).json({
      success: true,
      message: "Documentos obtenidos correctamente",
      data: documents,
    });
  } catch (error) {
    console.error("Error en getDocuments:", error);
    res.status(500).json({
      success: false,
      message: "Error al obtener los documentos",
      error:
        process.env.NODE_ENV === "development"
          ? error.message
          : "Error interno del servidor",
    });
  }
}
