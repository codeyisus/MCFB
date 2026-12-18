import { MongoClient, ObjectId } from "mongodb";
import dotenv from "dotenv";

dotenv.config();
const uri = process.env.MONGODB_URI;

// ✅ SINGLETON pattern con connection pooling
let cachedClient = null;
let cachedDb = null;

export async function connectToDatabase() {
  // Si ya tenemos conexión cachada, la reutilizamos
  if (cachedClient && cachedDb) {
    return { client: cachedClient, db: cachedDb };
  }

  try {
    // ✅ CONNECTION POOLING configurado correctamente
    const client = new MongoClient(uri, {
      maxPoolSize: 50,
      minPoolSize: 5,
      maxIdleTimeMS: 30000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 10000,
      serverSelectionTimeoutMS: 5000,
    });

    await client.connect();
    const db = client.db("MCF");

    // Cachear para reutilizar
    cachedClient = client;
    cachedDb = db;

    console.log("✅ Nueva conexión MongoDB establecida con connection pooling");
    return { client: cachedClient, db: cachedDb };
  } catch (error) {
    console.error("❌ Error al conectar a MongoDB:", error);
    throw error;
  }
}

// ✅ Obtener solo la base de datos (más simple para la mayoría de funciones)
export async function getDatabase() {
  const { db } = await connectToDatabase();
  return db;
}

// ✅ Obtener solo el cliente (si necesitas funcionalidades específicas)
export async function getClient() {
  const { client } = await connectToDatabase();
  return client;
}

// ✅ Función para desconectar (solo usar al final de la aplicación)
export async function disconnectFromDatabase() {
  if (cachedClient) {
    await cachedClient.close();
    cachedClient = null;
    cachedDb = null;
    console.log("🔌 Desconectado de MongoDB");
  }
}

// ✅ FUNCIONES ACTUALIZADAS (sin crear nuevo client en cada una)
export async function findDocuments({ collectionName, documentID }) {
  try {
    const db = await getDatabase(); // ✅ Usar getDatabase en lugar de connectToDatabase
    const collection = db.collection(collectionName);

    if (!ObjectId.isValid(documentID)) {
      return {
        success: false,
        message: "ID de documento no válido",
      };
    }

    const query = { _id: new ObjectId(documentID) };
    const document = await collection.findOne(query);

    if (document) {
      return { success: true, data: document };
    } else {
      return {
        success: false,
        message: "No se encontró ningún documento",
      };
    }
  } catch (error) {
    console.error("Error al obtener el documento:", error);
    return {
      success: false,
      message: "Error en la consulta",
      error: error.message,
    };
  }
  // ✅ NO hay finally, NO se cierra la conexión
}

export async function consultID(collectionName, username) {
  try {
    const db = await getDatabase(); // ✅ Usar getDatabase
    const collection = db.collection("ID_List");

    if (!collectionName || !username) {
      return {
        success: false,
        message: "Se requieren collectionName y username",
      };
    }

    const query = { collection_name: collectionName };
    const document = await collection.findOne(query);

    if (document && document.ids && document.ids[username]) {
      return {
        success: true,
        data: document.ids[username],
      };
    }

    return {
      success: false,
      message: "No se encontró el ID para el username especificado",
    };
  } catch (error) {
    console.error("Error al obtener el documento:", error);
    return {
      success: false,
      message: "Error en la consulta",
      error: error.message,
    };
  }
}

export async function addFieldData({
  collectionName,
  documentID,
  field,
  addData,
}) {
  try {
    if (!collectionName || !documentID || !field) {
      return {
        success: false,
        message: "Parámetros requeridos: collectionName, documentID, field",
        code: "MISSING_PARAMETERS",
      };
    }

    const db = await getDatabase();
    const collection = db.collection(collectionName);

    if (!ObjectId.isValid(documentID)) {
      return {
        success: false,
        message: "ID de documento no válido",
        code: "INVALID_DOCUMENT_ID",
      };
    }

    const query = { _id: new ObjectId(documentID) };
    const updateResult = await collection.updateOne(query, {
      $set: { [field]: addData },
    });

    if (updateResult.matchedCount === 0) {
      return {
        success: false,
        message: "Documento no encontrado",
        code: "DOCUMENT_NOT_FOUND",
        matchedCount: updateResult.matchedCount,
        modifiedCount: updateResult.modifiedCount,
      };
    }

    return {
      success: true,
      message: "Documento actualizado correctamente",
      matchedCount: updateResult.matchedCount,
      modifiedCount: updateResult.modifiedCount,
    };
  } catch (error) {
    console.error("Error en addFieldData:", error);
    return {
      success: false,
      message: `Error al actualizar documento: ${error.message}`,
      code: "DATABASE_ERROR",
    };
  }
}

export async function findMultipleDocuments({
  collectionName,
  filter = {},
  limit = 100,
}) {
  try {
    const db = await getDatabase();
    const collection = db.collection(collectionName);

    const documents = await collection.find(filter).limit(limit).toArray();

    return {
      success: true,
      data: documents,
      count: documents.length,
    };
  } catch (error) {
    console.error("Error al obtener documentos:", error);
    return {
      success: false,
      message: "Error en la consulta",
      error: error.message,
    };
  }
}
