import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";
import { calculateWorkPayments } from "./calculateWorkPayments.js";

// Función para agregar un pago a un cliente y recalcular sus fondos
export async function addClientPayment(req, res) {
  try {
    let clientId, amount, date;

    // Procesar datos del request según diferentes estructuras soportadas
    if (req.body.paymentData) {
      const paymentData = req.body.paymentData;
      clientId = paymentData.clientId;
      amount = paymentData.amount;
      date = paymentData.date;
    } else if (req.body.document) {
      const document = req.body.document;
      clientId = document.clientId;
      amount = document.amount;
      date = document.date;
    } else {
      return res.status(400).json({
        success: false,
        message: "Estructura de datos inválida",
      });
    }

    // Validaciones básicas de campos requeridos
    if (!clientId || typeof clientId !== "string" || clientId.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "El ID del cliente es requerido",
      });
    }

    if (!amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      return res.status(400).json({
        success: false,
        message: "El monto debe ser un número positivo",
      });
    }

    if (!date || typeof date !== "string" || date.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "La fecha es requerida",
      });
    }

    // Validar formato de fecha
    const paymentDate = new Date(date);
    if (isNaN(paymentDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Formato de fecha inválido",
      });
    }

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");

    // Verificar si el cliente existe en la base de datos
    const existingClient = await clientsCollection.findOne({
      _id: new ObjectId(clientId.trim()),
    });

    if (!existingClient) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    // Generar nombre único para el pago usando fecha y timestamp
    const year = paymentDate.getFullYear();
    const month = String(paymentDate.getMonth() + 1).padStart(2, "0");
    const day = String(paymentDate.getDate()).padStart(2, "0");
    const timestamp = Date.now();
    const randomSuffix = Math.floor(Math.random() * 1000);

    const paymentName = `pago${year}${month}${day}-${timestamp}-${randomSuffix}`;

    // Crear objeto de pago con datos normalizados
    const paymentObject = {
      name: paymentName,
      amount: parseFloat(amount),
      date: paymentDate,
      created_at: new Date(),
      uniqueId: `${clientId}-${timestamp}-${randomSuffix}`,
    };

    // Agregar pago al cliente y marcar para recálculo
    const result = await clientsCollection.updateOne(
      { _id: new ObjectId(clientId.trim()) },
      {
        $push: {
          client_payments: paymentObject,
        },
        $set: {
          updated_at: new Date(),
          need_recalculate: true,
        },
      }
    );

    if (result.modifiedCount === 0) {
      return res.status(500).json({
        success: false,
        message: "No se pudo agregar el pago al cliente",
      });
    }

    // Ejecutar cálculo automático de fondos después del pago
    try {
      await calculateWorkPayments(clientId);
    } catch (calculationError) {
      // El pago se registró exitosamente aunque el recálculo falle
    }

    // Retornar respuesta exitosa con datos del pago
    res.status(201).json({
      success: true,
      message: "Pago agregado exitosamente y recálculo iniciado",
      data: {
        payment: paymentObject,
        clientName: existingClient.name,
        modifiedCount: result.modifiedCount,
      },
    });
  } catch (error) {
    // Manejo de errores generales del servidor
    res.status(500).json({
      success: false,
      message: "Error al agregar el pago",
      error: error.message,
    });
  }
}
