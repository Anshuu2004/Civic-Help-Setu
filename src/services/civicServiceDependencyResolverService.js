/**
 * Civic Service Dependency Resolver (#1868)
 */
export function resolveServiceDependencies(serviceId, graph = {}) {
  const visited = new Set();
  const order = [];
  function dfs(node) {
    if (visited.has(node)) return;
    visited.add(node);
    for (const dep of graph[node] || []) dfs(dep);
    order.push(node);
  }
  dfs(serviceId);
  return order;
}
