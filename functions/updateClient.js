import { getDatabase } from "../configs/mongo-config.mjs";
import { ObjectId } from "mongodb";

export async function updateClient(req, res) {
  try {
    let clientId, clientName, area, agencies, companies;

    if (req.body.clientData?.formulario) {
      const formulario = req.body.clientData.formulario;
      clientId = req.body.clientData.clientId;
      clientName = formulario.clientName;
      area = formulario.area;
      agencies = formulario.agencies || [];
      companies = formulario.companies || [];
    } else if (req.body.document && req.body.idList) {
      const document = req.body.document;
      clientId = req.body.idList;
      clientName = document.name;
      area = document.area;
      agencies = document.agency || [];
      companies = document.companies || [];
    } else {
      return res.status(400).json({
        success: false,
        message: "Estructura de datos inválida",
      });
    }

    if (!clientId) {
      return res.status(400).json({
        success: false,
        message: "ID de cliente es requerido",
      });
    }

    if (!clientName?.trim()) {
      return res.status(400).json({
        success: false,
        message: "El nombre del cliente es requerido",
      });
    }

    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");
    const idListCollection = database.collection("ID_List");

    const objectId = new ObjectId(clientId);
    const currentClient = await clientsCollection.findOne({ _id: objectId });

    if (!currentClient) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    const oldName = currentClient.name;
    const nameChanged = oldName !== clientName.trim();

    const updateData = {
      name: clientName.trim(),
      area: area?.trim() || "",
      perfil_state: currentClient.perfil_state || "active",
      updated_at: new Date(),
      agencies: processArrayField(agencies),
      companies: processArrayField(companies, 20),
    };

    if (currentClient.creation_date)
      updateData.creation_date = currentClient.creation_date;
    if (currentClient.debt !== undefined) updateData.debt = currentClient.debt;
    if (currentClient.fund !== undefined) updateData.fund = currentClient.fund;

    const result = await clientsCollection.updateOne(
      { _id: objectId },
      { $set: updateData }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Cliente no encontrado",
      });
    }

    if (nameChanged) {
      try {
        const idListFilter = {
          collection_name: req.body.collection || "Clients",
        };

        await idListCollection.updateOne(idListFilter, {
          $unset: { [`ids.${oldName}`]: 1 },
        });

        await idListCollection.updateOne(
          idListFilter,
          { $set: { [`ids.${clientName.trim()}`]: objectId } },
          { upsert: true }
        );
      } catch (idListError) {
        console.error("Error al actualizar ID_List:", idListError);
      }
    }

    res.status(200).json({
      success: true,
      message: "Cliente actualizado correctamente",
      data: result,
      nameChanged: nameChanged,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error al actualizar el cliente",
      error: error.message,
    });
  }
}

function processArrayField(field, maxLength = null) {
  if (Array.isArray(field)) {
    return field
      .map((item) =>
        typeof item === "string"
          ? maxLength
            ? item.trim().substring(0, maxLength)
            : item.trim()
          : item
      )
      .filter((item) => item && item !== "");
  }

  if (typeof field === "string") {
    return field
      .split(",")
      .map((item) =>
        maxLength ? item.trim().substring(0, maxLength) : item.trim()
      )
      .filter((item) => item && item !== "");
  }

  return [];
}
