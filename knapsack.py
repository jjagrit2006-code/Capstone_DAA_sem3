from typing import List, Tuple
from models import Parcel


def knapsack_select_parcels(
    parcels: List[Parcel], capacity_kg: int
) -> Tuple[List[Parcel], int, List[List[int]]]:
    n = len(parcels)
    if n == 0 or capacity_kg <= 0:
        return [], 0, [[0] * (capacity_kg + 1) for _ in range(n + 1)]

    dp = [[0] * (capacity_kg + 1) for _ in range(n + 1)]

    for i in range(1, n + 1):
        item = parcels[i - 1]
        wt = item.weight_kg
        val = item.value
        for w in range(capacity_kg + 1):
            dp[i][w] = dp[i - 1][w]
            if wt <= w:
                candidate = dp[i - 1][w - wt] + val
                if candidate > dp[i][w]:
                    dp[i][w] = candidate

    selected: List[Parcel] = []
    w = capacity_kg
    for i in range(n, 0, -1):
        if dp[i][w] != dp[i - 1][w]:
            chosen = parcels[i - 1]
            selected.append(chosen)
            w -= chosen.weight_kg

    selected.reverse()
    return selected, dp[n][capacity_kg], dp
