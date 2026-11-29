import heapq
import math
from typing import Dict, List, Tuple


def dijkstra(
    graph: Dict[str, List[Tuple[str, float]]], start: str
) -> Tuple[Dict[str, float], Dict[str, str]]:
    dist: Dict[str, float] = {node: math.inf for node in graph}
    parent: Dict[str, str] = {}
    if start not in graph:
        return dist, parent

    dist[start] = 0.0
    pq: List[Tuple[float, str]] = [(0.0, start)]

    while pq:
        cur_d, u = heapq.heappop(pq)
        if cur_d > dist[u]:
            continue
        for v, weight in graph.get(u, []):
            if weight < 0:
                raise ValueError("Graph edge weights must be non-negative.")
            new_d = cur_d + weight
            if new_d < dist[v]:
                dist[v] = new_d
                parent[v] = u
                heapq.heappush(pq, (new_d, v))

    return dist, parent


def nearest_neighbor_route(
    graph: Dict[str, List[Tuple[str, float]]],
    depot: str,
    stops: List[str],
) -> Tuple[List[str], float]:
    relevant_nodes = list(dict.fromkeys([depot] + stops))
    all_dists: Dict[str, Dict[str, float]] = {}
    for src in relevant_nodes:
        d_map, _ = dijkstra(graph, src)
        all_dists[src] = d_map

    unvisited = [s for s in stops if s != depot]
    current = depot
    route = [depot]
    total_cost = 0.0

    while unvisited:
        next_node = min(
            unvisited,
            key=lambda candidate: all_dists[current].get(candidate, math.inf),
        )
        leg_cost = all_dists[current].get(next_node, math.inf)
        if math.isinf(leg_cost):
            raise RuntimeError(f"No path from {current} to {next_node}")
        total_cost += leg_cost
        route.append(next_node)
        current = next_node
        unvisited.remove(next_node)

    return_cost = all_dists[current].get(depot, math.inf)
    if math.isinf(return_cost):
        raise RuntimeError(f"No return path from {current} to {depot}")
    total_cost += return_cost
    route.append(depot)

    return route, round(total_cost, 2)
