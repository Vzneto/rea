// Paginação uniforme compatível com o padrão do Registro Ponto.
export function pageParams(req) {
  const page = Math.max(0, parseInt(req.query.page ?? "0", 10) || 0);
  const perPage = Math.min(
    500,
    Math.max(1, parseInt(req.query.perPage ?? "50", 10) || 50),
  );
  return { page, perPage, offset: page * perPage };
}

export function pageEnvelope(items, total, page, perPage) {
  const totalPages = Math.ceil(total / perPage) || 0;
  return {
    pageIndex: page,
    totalPages,
    totalItems: total,
    pageItemsStartsAt: total ? page * perPage + 1 : 0,
    pageItemsEndsAt: Math.min(total, (page + 1) * perPage),
    hasPreviousPage: page > 0,
    hasNextPage: page + 1 < totalPages,
    items,
  };
}

// wrapper async -> captura erros para o handler central
export const h = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
