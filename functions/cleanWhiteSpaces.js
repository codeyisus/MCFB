import { ObjectId } from "mongodb";

/**
 * Limpia campos vacíos de forma específica en una ruta dada
 */
export async function cleanWhiteSpaces(
  collection,
  documentId,
  modifiedPath = ""
) {
  try {
    console.log("🧹 Iniciando limpieza optimizada de campos vacíos");
    console.log("📄 Documento ID:", documentId);
    console.log("📍 Ruta modificada:", modifiedPath || "Toda la estructura");

    const document = await collection.findOne({
      _id: new ObjectId(documentId),
    });
    if (!document) {
      console.log("❌ Documento no encontrado");
      return { cleaned: false, message: "Documento no encontrado" };
    }

    let cleanupResult;

    if (modifiedPath) {
      cleanupResult = await performOptimizedCleanup(
        collection,
        documentId,
        document,
        modifiedPath
      );
    } else {
      cleanupResult = await performRecursiveCleanup(
        collection,
        documentId,
        document
      );
    }

    console.log("✅ Limpieza completada");
    return cleanupResult;
  } catch (error) {
    console.error("❌ Error en cleanWhiteSpaces:", error.message);
    throw error;
  }
}

/**
 * Limpieza optimizada - solo revisa la ruta modificada y sus padres
 */
async function performOptimizedCleanup(
  collection,
  documentId,
  document,
  modifiedPath
) {
  let totalOperations = 0;
  let allFieldsRemoved = [];

  console.log("🎯 Ejecutando limpieza optimizada en ruta:", modifiedPath);
  const pathParts = modifiedPath.split(".").filter((part) => part !== "");

  if (pathParts.length === 0) {
    console.log("⚠️ Ruta vacía, realizando limpieza completa");
    return await performRecursiveCleanup(collection, documentId, document);
  }

  // Realizar múltiples pasadas hasta que no haya más cambios
  let hasChanges = true;
  let currentDocument = JSON.parse(JSON.stringify(document));
  let iteration = 0;

  while (hasChanges && iteration < 5) {
    iteration++;
    console.log(`\n🔄 Pasada ${iteration} de limpieza...`);

    const fieldsToUnset = new Set();
    hasChanges = false;

    // Analizar desde el campo más específico hacia los padres
    for (let i = pathParts.length; i >= 0; i--) {
      const currentPath = pathParts.slice(0, i).join(".");

      // Si ya encontramos campos en niveles más específicos, saltar este nivel
      if (fieldsToUnset.size > 0 && i < pathParts.length) {
        console.log(
          `⏭️  Saltando nivel ${currentPath} - ya hay campos marcados`
        );
        continue;
      }

      console.log(`🔍 Analizando nivel: "${currentPath || "raíz"}"`);
      const currentFieldsToUnset = analyzePath(currentDocument, currentPath);

      currentFieldsToUnset.forEach((fieldPath) => {
        if (!fieldsToUnset.has(fieldPath)) {
          fieldsToUnset.add(fieldPath);
          hasChanges = true;
          console.log(`🗑️  Marcado para eliminar: ${fieldPath}`);
        }
      });
    }

    // Ejecutar operaciones si hay campos para eliminar
    if (fieldsToUnset.size > 0) {
      const fieldsArray = Array.from(fieldsToUnset);

      // Ordenar por longitud de ruta (más específicos primero)
      fieldsArray.sort((a, b) => {
        const aDepth = a.split(".").length;
        const bDepth = b.split(".").length;
        return bDepth - aDepth; // Más profundo primero
      });

      console.log(`📋 Campos ordenados para eliminar:`, fieldsArray);

      // Procesar cada campo individualmente
      for (const fieldPath of fieldsArray) {
        const unsetOperations = {};
        unsetOperations[fieldPath] = "";

        console.log(`🔄 Eliminando: ${fieldPath}`);

        try {
          const result = await collection.updateOne(
            { _id: new ObjectId(documentId) },
            {
              $unset: unsetOperations,
              $currentDate: { updated_at: true },
            }
          );

          if (result.modifiedCount > 0) {
            console.log(`✅ Eliminado: ${fieldPath}`);
            totalOperations++;
            allFieldsRemoved.push(fieldPath);

            // Actualizar el documento actual para la siguiente pasada
            currentDocument = await collection.findOne({
              _id: new ObjectId(documentId),
            });
            if (!currentDocument) break;
          } else {
            console.log(`⚠️ No se modificó: ${fieldPath}`);
          }
        } catch (error) {
          console.error(`❌ Error eliminando ${fieldPath}:`, error.message);
          // Continuar con el siguiente campo
        }
      }
    } else {
      console.log("✅ No se encontraron más campos vacíos");
      break;
    }
  }

  if (totalOperations > 0) {
    return {
      cleaned: true,
      operationsExecuted: totalOperations,
      modifiedCount: totalOperations,
      fieldsRemoved: allFieldsRemoved,
      optimized: true,
      iterations: iteration,
    };
  } else {
    console.log("✅ No se encontraron campos vacíos en la ruta analizada");
    return {
      cleaned: false,
      operationsExecuted: 0,
      modifiedCount: 0,
      fieldsRemoved: [],
      optimized: true,
    };
  }
}

/**
 * Analiza una ruta específica y busca campos vacíos
 */
function analyzePath(document, currentPath) {
  const fieldsToUnset = [];

  try {
    const currentValue = getValueByPath(document, currentPath);

    if (currentValue === undefined) {
      console.log(`⏭️  Ruta no existe: ${currentPath}`);
      return fieldsToUnset;
    }

    // NO eliminar la ruta raíz completa
    if (!currentPath) {
      console.log(`⏭️  Ruta raíz - no se elimina`);
      return fieldsToUnset;
    }

    if (isEmptyValue(currentValue)) {
      console.log(`🗑️  Ruta vacía: ${currentPath}`);
      fieldsToUnset.push(currentPath);
      return fieldsToUnset;
    }

    if (isObject(currentValue)) {
      console.log(`🔍 Analizando objeto: ${currentPath}`);

      if (Object.keys(currentValue).length === 0) {
        console.log(`🗑️  Objeto vacío: ${currentPath}`);
        fieldsToUnset.push(currentPath);
        return fieldsToUnset;
      }

      // VERIFICAR SI EL OBJETO SOLO TIENE CAMPOS FECHA
      if (hasOnlyDateField(currentValue)) {
        console.log(`🗑️  Objeto con solo campos fecha: ${currentPath}`);
        fieldsToUnset.push(currentPath);
        return fieldsToUnset;
      }

      let hasValidFields = false;
      let emptyFieldsCount = 0;

      for (const [key, value] of Object.entries(currentValue)) {
        const fieldPath = currentPath ? `${currentPath}.${key}` : key;

        if (isProtectedField(key, fieldPath)) {
          console.log(`⏭️  Campo protegido: ${fieldPath}`);
          hasValidFields = true;
          continue;
        }

        // Verificar si es un campo de fecha
        const isDateField =
          (typeof value === "object" && value !== null && "$date" in value) ||
          value instanceof Date ||
          (typeof value === "string" && isIsoDateString(value));

        if (isEmptyValue(value)) {
          console.log(`🗑️  Campo vacío: ${fieldPath}`);
          fieldsToUnset.push(fieldPath);
          emptyFieldsCount++;
        } else if (isObject(value) && Object.keys(value).length === 0) {
          console.log(`🗑️  Sub-objeto vacío: ${fieldPath}`);
          fieldsToUnset.push(fieldPath);
          emptyFieldsCount++;
        } else if (isDateField) {
          console.log(`📅 Campo fecha: ${fieldPath}`);
          emptyFieldsCount++; // Los campos fecha cuentan como "eliminables"
        } else {
          hasValidFields = true;
          console.log(`✅ Campo válido: ${fieldPath}`, typeof value);
        }
      }

      // Solo eliminar el objeto padre si TODOS sus campos son eliminables
      const totalFields = Object.keys(currentValue).length;
      if (!hasValidFields && emptyFieldsCount === totalFields && currentPath) {
        console.log(`🗑️  Objeto completamente eliminable: ${currentPath}`);
        // En lugar de agregar el objeto padre, eliminamos todos sus campos individualmente
        // Esto evita conflictos con MongoDB
        for (const [key] of Object.entries(currentValue)) {
          const fieldPath = `${currentPath}.${key}`;
          if (!fieldsToUnset.includes(fieldPath)) {
            console.log(`🗑️  Agregando campo del objeto padre: ${fieldPath}`);
            fieldsToUnset.push(fieldPath);
          }
        }
      }
    } else if (Array.isArray(currentValue) && currentValue.length === 0) {
      console.log(`🗑️  Array vacío: ${currentPath}`);
      fieldsToUnset.push(currentPath);
    }
  } catch (error) {
    console.error(`❌ Error analizando ruta ${currentPath}:`, error.message);
  }

  return fieldsToUnset;
}

/**
 * Obtiene el valor de un objeto usando una ruta de acceso
 */
function getValueByPath(obj, path) {
  if (!path) return obj;

  return path.split(".").reduce((current, key) => {
    return current && current[key] !== undefined ? current[key] : undefined;
  }, obj);
}

/**
 * Verifica si un campo está protegido y no debe ser eliminado
 */
function isProtectedField(key, fullPath) {
  const protectedFields = [
    "_id",
    "created_at",
    "updated_at",
    "name",
    "area",
    "agencies",
    "companies",
    "perfil_state",
    "fund",
    "need_recalculate",
  ];

  // Para Documentation, proteger campos específicos
  const documentationProtected = [
    "name",
    "year",
    "month",
    "day",
    "doc_type",
    "client",
    "notes",
    "bill",
    "unidades_cobro_bill",
    "unidades_cobro_upload_notes",
    "cantidad_subclientes",
    "open",
    "spr",
    "we_do_the_bill",
    "upload_to_system",
    "fecha_original",
  ];

  // NO proteger workers ni sus subcampos
  const unprotectedFields = ["workers"];

  if (unprotectedFields.includes(key)) {
    return false;
  }

  if (protectedFields.includes(key) || documentationProtected.includes(key)) {
    return true;
  }

  return false;
}

/**
 * Verifica si un valor está vacío
 */
function isEmptyValue(value) {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (typeof value === "string" && value.trim() === "")
  );
}

/**
 * Verifica si es un objeto (no array, no null)
 */
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Verifica si un objeto tiene solo campos de tipo fecha
 */
function hasOnlyDateField(obj) {
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;

  // Verificar si TODOS los campos son de tipo fecha
  const allFieldsAreDates = keys.every((key) => {
    const value = obj[key];

    // Caso 1: Objeto con formato MongoDB Date { $date: "..." }
    if (typeof value === "object" && value !== null && "$date" in value) {
      return true;
    }

    // Caso 2: Objeto Date de JavaScript
    if (value instanceof Date) {
      return true;
    }

    // Caso 3: String que parece fecha (formato ISO)
    if (typeof value === "string" && isIsoDateString(value)) {
      return true;
    }

    return false;
  });

  return allFieldsAreDates;
}

/**
 * Verifica si un string tiene formato de fecha ISO
 */
function isIsoDateString(value) {
  if (typeof value !== "string") return false;

  // Patrón para fechas ISO: YYYY-MM-DDTHH:mm:ss.sssZ
  const isoDatePattern =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;
  return isoDatePattern.test(value);
}

/**
 * Limpieza recursiva completa (fallback)
 */
async function performRecursiveCleanup(collection, documentId, document) {
  console.log("🔍 Ejecutando limpieza recursiva completa...");

  const unsetOperations = {};
  let totalOperations = 0;

  function analyzeObject(obj, currentPath = "") {
    for (const [key, value] of Object.entries(obj)) {
      const fieldPath = currentPath ? `${currentPath}.${key}` : key;

      if (isProtectedField(key, fieldPath)) {
        continue;
      }

      if (isEmptyValue(value)) {
        unsetOperations[fieldPath] = "";
        totalOperations++;
      } else if (isObject(value) && Object.keys(value).length === 0) {
        unsetOperations[fieldPath] = "";
        totalOperations++;
      } else if (Array.isArray(value) && value.length === 0) {
        unsetOperations[fieldPath] = "";
        totalOperations++;
      } else if (hasOnlyDateField(value)) {
        unsetOperations[fieldPath] = "";
        totalOperations++;
      } else if (isObject(value)) {
        analyzeObject(value, fieldPath);
      }
    }
  }

  analyzeObject(document);

  if (totalOperations > 0) {
    const result = await collection.updateOne(
      { _id: new ObjectId(documentId) },
      {
        $unset: unsetOperations,
        $currentDate: { updated_at: true },
      }
    );

    return {
      cleaned: true,
      operationsExecuted: totalOperations,
      modifiedCount: result.modifiedCount,
      fieldsRemoved: Object.keys(unsetOperations),
      optimized: false,
    };
  } else {
    return {
      cleaned: false,
      operationsExecuted: 0,
      modifiedCount: 0,
      fieldsRemoved: [],
      optimized: false,
    };
  }
}
