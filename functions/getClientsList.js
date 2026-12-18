import { getDatabase } from "../configs/mongo-config.mjs";

export async function getClientsList(req, res) {
  try {
    const database = await getDatabase();
    const clientsCollection = database.collection("Clients");

    const page = req.body.page || req.query.page;
    const filters = req.body.filters || {};
    const action = req.body.action;

    let projection = { name: 1, area: 1, fund: 1, _id: 1 };
    let message = "Lista de clientes obtenida correctamente";
    let query = {};

    // ✅ CONDICIÓN ESPECÍFICA PARA CLIENTES ACTIVOS
    if (action === "getActiveClientsList") {
      projection = {
        name: 1,
        area: 1,
        _id: 1,
        perfil_state: 1,
      };
      query.perfil_state = "active";
      message = "Lista de clientes activos obtenida correctamente";

      // Aplicar filtros adicionales si existen
      if (filters.area && filters.area !== "") {
        query.area = filters.area;
      }
      if (filters.client && filters.client !== "") {
        query.name = { $regex: filters.client, $options: "i" };
      }

      const activeClients = await clientsCollection
        .find(query, { projection })
        .sort({ name: 1 })
        .toArray();

      return res.status(200).json({
        success: true,
        message: message,
        data: activeClients,
      });
    }

    // Configuración de proyección y query según la página solicitada
    if (page === "Collections") {
      projection = { name: 1, area: 1, fund: 1, _id: 1 };

      // Construcción dinámica de proyección para datos anuales/mensuales
      if (filters.year && filters.year !== "") {
        const yearKey = `year_${filters.year}`;

        if (filters.month && filters.month !== "") {
          const monthKey = `month_${filters.month}`;

          if (filters.workType && filters.workType !== "") {
            projection[`${yearKey}.${monthKey}.${filters.workType}`] = 1;
          } else {
            projection[`${yearKey}.${monthKey}`] = 1;
          }
        } else {
          projection[yearKey] = 1;
        }
      } else {
        // Proyección por defecto para múltiples años
        projection.year_2023 = 1;
        projection.year_2024 = 1;
        projection.year_2025 = 1;
        projection.year_2026 = 1;
      }

      message = "Lista de clientes para Collections obtenida correctamente";

      // Filtros específicos para Collections
      if (filters.year && filters.year !== "") {
        const yearKey = `year_${filters.year}`;
        query[yearKey] = { $exists: true, $ne: null };

        if (filters.month && filters.month !== "") {
          const monthKey = `month_${filters.month}`;
          query[`${yearKey}.${monthKey}`] = { $exists: true, $ne: null };

          if (filters.workType && filters.workType !== "") {
            query[`${yearKey}.${monthKey}.${filters.workType}`] = {
              $exists: true,
              $ne: null,
            };
          }
        }
      } else {
        query.$or = [
          { year_2025: { $exists: true, $ne: null } },
          { year_2026: { $exists: true, $ne: null } },
        ];
      }
    } else if (page === "CollectionHistory") {
      projection = { name: 1, area: 1, paid_list: 1, _id: 1 };
      message =
        "Lista de clientes para historial de pagos obtenida correctamente";
      query.paid_list = { $exists: true, $ne: null };
    } else if (page === "Clients") {
      projection = {
        name: 1,
        area: 1,
        _id: 1,
        updated_at: 1,
        perfil_state: 1,
        agencies: 1,
        companies: 1,
      };
      message = "Lista de clientes obtenida correctamente";

      // Filtros para página Clients
      if (filters.area) {
        query.area = filters.area;
      }
      if (filters.perfilState) {
        query.perfil_state = filters.perfilState;
      }
    } else if (page === "Documentation") {
      projection = {
        name: 1,
        area: 1,
        _id: 1,
        documents: 1,
        document_status: 1,
      };
      message = "Lista de clientes para Documentation obtenida correctamente";

      // Filtro para Documentation
      if (filters.documentStatus) {
        query.document_status = filters.documentStatus;
      }
    }

    // Filtro por nombre de cliente (aplica a todas las páginas)
    if (filters.client && filters.client !== "") {
      query.name = { $regex: filters.client, $options: "i" };
    }

    const clients = await clientsCollection
      .find(query, { projection })
      .sort({ name: 1 })
      .toArray();

    res.status(200).json({
      success: true,
      message: message,
      data: clients,
    });
  } catch (error) {
    console.error("Error en getClientsList:", error);
    res.status(500).json({
      success: false,
      message: "Error al obtener la lista de clientes",
      error: error.message,
    });
  }
}
