import { consultID } from "../configs/mongo-config.mjs";
import { findDocuments } from "../configs/mongo-config.mjs";
export async function calculateUserMoneyAction({
  username,
  documentID,
  documentData,
}) {
  try {
    // Validar campos requeridos
    if (!username || !documentID || !documentData) {
      return {
        success: false,
        message: "Campos requeridos faltantes",
        code: "MISSING_FIELDS",
      };
    }

    if (!documentIDResult.success) {
      return {
        success: false,
        message: `Documento ${documentName} no encontrado en ID_List`,
        code: "DOCUMENT_NOT_IN_LIST",
      };
    }

    // LUEGO: Buscar el documento usando el ObjectId
    const result = await findDocuments({
      collectionName: "Bills",
      documentID: documentIDResult.data, // ← Usar el ObjectId real
    });

    if (!result.success) {
      return {
        success: false,
        message: `Documento ${documentName} no encontrado en Bills`,
        code: "DOCUMENT_NOT_FOUND",
      };
    }

    // ... resto del código de cálculo ...
    let notesUnits = 0;
    let openUnits = 0;
    let sprUnits = 0;

    if (documentData.notes && result.data.doc_types?.notes) {
      notesUnits = result.data.units;
      if (
        result.data.doc_types.notes.worker === username &&
        result.data.doc_types.notes.supervisor
      ) {
        notesUnits = notesUnits / 2;
      }
    }

    if (documentData.spr && result.data.doc_types?.spr) {
      sprUnits = result.data.units;
      if (
        result.data.doc_types.spr.worker === username &&
        result.data.doc_types.spr.supervisor
      ) {
        sprUnits = sprUnits / 2;
      }
    }

    if (documentData.open && result.data.doc_types?.open) {
      openUnits = result.data.units;
      if (
        result.data.doc_types.open.worker === username &&
        result.data.doc_types.open.supervisor
      ) {
        openUnits = openUnits / 2;
      }
    }

    const userMoney = (notesUnits + openUnits + sprUnits) * 0.2;

    return {
      success: true,
      data: parseFloat(userMoney.toFixed(2)),
      breakdown: {
        notesUnits,
        openUnits,
        sprUnits,
        document: documentName,
      },
    };
  } catch (error) {
    console.error(`Error calculando dinero para ${documentName}:`, error);
    return {
      success: false,
      message: "Error en el cálculo",
      code: "CALCULATION_ERROR",
      error: error.message,
    };
  }
}
