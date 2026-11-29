from typing import List, Tuple
from models import Parcel


def _parcel_sort_key(p: Parcel) -> Tuple[int, float, str]:
    return (-p.priority, p.deadline_hr, p.parcel_id)


def merge_sort_parcels(parcels: List[Parcel]) -> List[Parcel]:
    if len(parcels) <= 1:
        return parcels[:]
    mid = len(parcels) // 2
    left = merge_sort_parcels(parcels[:mid])
    right = merge_sort_parcels(parcels[mid:])
    return _merge(left, right)


def _merge(left: List[Parcel], right: List[Parcel]) -> List[Parcel]:
    merged: List[Parcel] = []
    i = j = 0
    while i < len(left) and j < len(right):
        if _parcel_sort_key(left[i]) <= _parcel_sort_key(right[j]):
            merged.append(left[i])
            i += 1
        else:
            merged.append(right[j])
            j += 1
    merged.extend(left[i:])
    merged.extend(right[j:])
    return merged
