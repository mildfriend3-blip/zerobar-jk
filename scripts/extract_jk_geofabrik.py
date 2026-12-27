"""
Extracts authoritative Jammu & Kashmir UT (Jammu Division + Kashmir Division,
excluding Ladakh UT) and optional Ladakh UT geographical datasets from
Geofabrik's `northern-zone-latest.osm.pbf` using pyosmium + shapely.
"""

import json
import math
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import osmium
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT_DIR = Path(__file__).resolve().parent.parent
OSM_DIR = ROOT_DIR / "maps" / "osm"
PBF_PATH = OSM_DIR / "northern-zone-latest.osm.pbf"

JAMMU_DISTRICTS = {
    "jammu", "samba", "kathua", "udhampur", "reasi",
    "rajouri", "poonch", "punch", "doda", "ramban", "kishtwar",
}
KASHMIR_DISTRICTS = {
    "srinagar", "budgam", "badgam", "anantnag", "pulwama", "shopian", "shupiyan",
    "kulgam", "baramulla", "bandipora", "bandipore", "ganderbal", "kupwara",
}
LADAKH_DISTRICTS = {"leh", "kargil"}

# Fallback bounding boxes ONLY used if relation assembly misses an admin polygon;
# primary clipping uses the real OSM administrative boundary relation.
JK_APPROX_BBOX = (73.70, 32.25, 76.85, 34.85)  # (min_lon, min_lat, max_lon, max_lat)

HIGHWAY_TYPES = {
    "motorway", "motorway_link", "trunk", "trunk_link",
    "primary", "primary_link", "secondary", "secondary_link",
    "tertiary", "tertiary_link", "unclassified", "residential",
    "living_street", "service", "pedestrian", "footway",
    "path", "steps", "track", "cycleway", "road",
}


def classify_division(district_name: str, lat: float) -> str:
    n = (district_name or "").lower()
    for d in JAMMU_DISTRICTS:
        if d in n:
            return "jammu"
    for d in KASHMIR_DISTRICTS:
        if d in n:
            return "kashmir"
    for d in LADAKH_DISTRICTS:
        if d in n:
            return "ladakh"
    return "kashmir" if lat >= 33.48 else "jammu"


class BoundaryCollector(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.jk_ut_geoms = []
        self.ladakh_ut_geoms = []
        self.district_features = []
        self.geojson_factory = osmium.geom.GeoJSONFactory()

    def area(self, a):
        tags = a.tags
        if tags.get("boundary") != "administrative":
            return
        admin_level = tags.get("admin_level", "")
        name = tags.get("name:en") or tags.get("name") or ""
        nl = name.lower()

        is_jk_ut = admin_level == "4" and ("jammu and kashmir" in nl or "jammu & kashmir" in nl)
        is_ladakh_ut = admin_level == "4" and "ladakh" in nl
        is_district = admin_level in ("5", "6") and any(
            d in nl for d in (JAMMU_DISTRICTS | KASHMIR_DISTRICTS | LADAKH_DISTRICTS)
        )

        if not (is_jk_ut or is_ladakh_ut or is_district):
            return

        try:
            gj_str = self.geojson_factory.create_multipolygon(a)
            geom = shape(json.loads(gj_str))
            if not geom.is_valid:
                geom = geom.buffer(0)
        except Exception:
            return

        if is_jk_ut:
            self.jk_ut_geoms.append((name, geom))
            print(f"[Boundary] Found J&K UT admin_level=4: {name}")
        elif is_ladakh_ut:
            self.ladakh_ut_geoms.append((name, geom))
            print(f"[Boundary] Found Ladakh UT admin_level=4: {name}")
        elif is_district:
            centroid = geom.centroid
            div = classify_division(name, centroid.y)
            self.district_features.append({
                "name": name,
                "name_hi": tags.get("name:hi"),
                "admin_level": admin_level,
                "division": div,
                "osm_id": a.orig_id(),
                "geom": geom,
            })


def classify_hospital_type(tags):
    amenity = tags.get("amenity") or tags.get("healthcare") or ""
    name_l = (tags.get("name") or "").lower()
    op = (tags.get("operator:type") or tags.get("operator") or "").lower()
    if amenity == "pharmacy" or tags.get("shop") == "chemist":
        return "pharmacy"
    if amenity in ("clinic", "doctors", "doctor"):
        return "clinic"
    if "medical college" in name_l or "gmc" in name_l or "aiims" in name_l or "skims" in name_l:
        return "medical_college"
    if tags.get("emergency") == "yes" or amenity == "ambulance_station":
        return "emergency_facility"
    if any(k in op or k in name_l for k in ("government", "govt", "district hospital", "sub district", "smhs", "ld hospital")):
        return "government_hospital"
    if "private" in op:
        return "private_hospital"
    return "hospital"


def classify_poi(tags):
    if tags.get("aeroway") == "aerodrome":
        return "airport", "airport_terminal"
    if tags.get("railway") in ("station", "halt"):
        return "railway", "railway_station"
    if tags.get("railway") == "level_crossing":
        return "transport", "railway_crossing"
    if tags.get("amenity") == "bus_station":
        return "transport", "bus_stand"
    if tags.get("highway") == "bus_stop" or tags.get("public_transport") in ("station", "platform", "stop_position"):
        nl = (tags.get("name") or "").lower()
        if "matador" in nl:
            return "transport", "matador_stop"
        if "e-bus" in nl or "ebus" in nl or "smart city" in nl:
            return "transport", "ebus_stop"
        return "transport", "bus_stop"
    if tags.get("amenity") == "taxi":
        return "transport", "taxi_stand"
    if tags.get("amenity") == "parking":
        return "parking", "parking"
    if tags.get("amenity") in ("hospital", "ambulance_station") or tags.get("healthcare") == "hospital":
        return "hospital", classify_hospital_type(tags)
    if tags.get("amenity") in ("clinic", "doctors") or tags.get("healthcare") in ("clinic", "doctor"):
        return "hospital", "clinic"
    if tags.get("amenity") == "pharmacy" or tags.get("healthcare") == "pharmacy" or tags.get("shop") == "chemist":
        return "pharmacy", "pharmacy"
    if tags.get("amenity") == "police":
        return "police", "police_station"
    if tags.get("amenity") == "fire_station":
        return "fire_station", "fire_station"
    if tags.get("amenity") in ("townhall", "courthouse") or tags.get("office") == "government":
        return "govt_office", tags.get("amenity") or "government_office"
    if tags.get("amenity") == "post_office":
        return "post_office", "post_office"
    if tags.get("amenity") in ("atm", "bank"):
        return "atm_bank", tags.get("amenity")
    if tags.get("amenity") == "toilets":
        return "toilets", "public_toilet"
    if tags.get("amenity") == "fuel":
        return "fuel", "petrol_pump"
    if tags.get("amenity") in ("restaurant", "cafe", "fast_food"):
        return "restaurant", tags.get("amenity")
    if tags.get("tourism") in ("hotel", "guest_house", "hostel"):
        return "hotel", tags.get("tourism")
    if tags.get("shop") or tags.get("amenity") == "marketplace":
        return "shop", tags.get("shop") or "marketplace"
    if tags.get("amenity") in ("university", "college", "school"):
        return "education", tags.get("amenity")
    if tags.get("amenity") == "place_of_worship":
        return "religious", tags.get("religion") or "place_of_worship"
    if tags.get("tourism") == "information":
        return "tourist_info", "tourist_information"
    if tags.get("tourism") == "attraction":
        return "landmark", "attraction"
    if tags.get("natural") == "peak":
        return "peak", "mountain_peak"
    if tags.get("place"):
        return "place", tags.get("place")
    if tags.get("addr:housenumber"):
        return "address", "housenumber"
    return "other", "poi"


def classify_building_kind(tags):
    b = (tags.get("building") or "").lower()
    if tags.get("amenity") == "hospital" or b == "hospital":
        return "hospital"
    if tags.get("amenity") in ("school", "college", "university") or b in ("school", "university", "college"):
        return "education"
    if tags.get("railway") == "station" or b == "train_station":
        return "station"
    if tags.get("amenity") == "bus_station" or b == "transportation":
        return "terminal"
    if tags.get("office") == "government" or tags.get("amenity") == "townhall" or b in ("government", "public"):
        return "government"
    if tags.get("shop") or b in ("commercial", "retail"):
        return "commercial"
    if b in ("apartments", "house", "residential"):
        return "residential"
    return "building"


def build_address(tags):
    parts = [
        tags.get("addr:housenumber"),
        tags.get("addr:street"),
        tags.get("addr:suburb") or tags.get("addr:locality"),
        tags.get("addr:city") or tags.get("addr:district"),
        tags.get("addr:postcode"),
    ]
    clean = [p for p in parts if p]
    return ", ".join(clean) if clean else tags.get("addr:full")


class JKDataExtractor(osmium.SimpleHandler):
    def __init__(self, jk_prep, jk_bounds, district_preps, ladakh_prep=None):
        super().__init__()
        self.jk_prep = jk_prep
        self.jk_bounds = jk_bounds  # (minx, miny, maxx, maxy)
        self.district_preps = district_preps  # list of (name, division, prep_geom)
        self.ladakh_prep = ladakh_prep
        self.now_iso = datetime.now(timezone.utc).isoformat()

        self.pois = []
        self.hospitals = []
        self.transit_stops = []
        self.roads = []
        self.buildings = []
        self.landuse = []
        self.water = []
        self.railways = []
        self.ladakh_pois = []
        self.ladakh_roads = []
        self.streets_agg = {}
        self.seen_ids = set()

        self.unnamed_roads = 0
        self.pedestrian_roads = 0
        self.bridge_roads = 0
        self.tunnel_roads = 0
        self.district_road_counts = {}
        self.district_poi_counts = {}

    def _in_jk_bbox(self, lon, lat):
        minx, miny, maxx, maxy = self.jk_bounds
        return minx <= lon <= maxx and miny <= lat <= maxy

    def _find_district(self, lon, lat):
        pt = Point(lon, lat)
        for d_name, div, p_geom in self.district_preps:
            if p_geom.contains(pt):
                return d_name, div
        return None, ("kashmir" if lat >= 33.48 else "jammu")

    def _handle_poi(self, osm_type, osm_id, tags, lon, lat):
        interesting = any(
            k in tags
            for k in (
                "amenity", "healthcare", "shop", "tourism", "place",
                "aeroway", "railway", "public_transport", "office", "addr:housenumber",
            )
        ) or tags.get("highway") == "bus_stop" or (tags.get("natural") == "peak" and tags.get("name"))
        if not interesting:
            return

        pt = Point(lon, lat)
        in_jk = self._in_jk_bbox(lon, lat) and self.jk_prep.contains(pt)
        in_ladakh = (not in_jk) and (self.ladakh_prep is not None) and self.ladakh_prep.contains(pt)
        if not (in_jk or in_ladakh):
            return

        uid = f"osm-{osm_type}-{osm_id}"
        if uid in self.seen_ids:
            return
        self.seen_ids.add(uid)

        cat, subcat = classify_poi(tags)
        addr = build_address(tags)
        name = (
            tags.get("name:en")
            or tags.get("name")
            or addr
            or tags.get("operator")
            or f"{subcat.replace('_', ' ')} ({osm_id})"
        )
        rec = {
            "id": uid,
            "osm_id": osm_id,
            "osm_type": osm_type,
            "name": name,
            "name_hi": tags.get("name:hi"),
            "name_dogri": None,
            "category": cat,
            "subcategory": subcat,
            "description": tags.get("description") or (f"Elevation: {tags.get('ele')}m" if tags.get("ele") else None),
            "latitude": round(lat, 6),
            "longitude": round(lon, 6),
            "address": addr,
            "phone": tags.get("phone") or tags.get("contact:phone"),
            "opening_hours": tags.get("opening_hours"),
            "source": "OpenStreetMap",
            "source_url": f"https://www.openstreetmap.org/{osm_type}/{osm_id}",
            "verification_status": "osm_sourced",
            "last_verified_at": self.now_iso,
            "updated_at": self.now_iso,
        }

        if in_ladakh:
            self.ladakh_pois.append(rec)
            return

        d_name, div = self._find_district(lon, lat)
        rec["division"] = div
        rec["district"] = d_name
        self.pois.append(rec)
        if d_name:
            self.district_poi_counts[d_name] = self.district_poi_counts.get(d_name, 0) + 1

        if cat in ("hospital", "pharmacy"):
            self.hospitals.append({
                "id": uid,
                "osm_id": osm_id,
                "hospital_name": name,
                "hospital_name_hi": tags.get("name:hi"),
                "latitude": rec["latitude"],
                "longitude": rec["longitude"],
                "hospital_type": classify_hospital_type(tags),
                "emergency_available": True if tags.get("emergency") == "yes" else (False if tags.get("emergency") == "no" else None),
                "phone_number": rec["phone"],
                "address": addr,
                "opening_hours": rec["opening_hours"],
                "division": div,
                "district": d_name,
                "source": "OpenStreetMap",
                "source_url": rec["source_url"],
                "verification_status": "osm_sourced",
                "last_verified_at": self.now_iso,
            })

        if (cat == "transport" and subcat != "railway_crossing") or cat in ("railway", "airport"):
            stop_cat = (
                "railway_station" if subcat == "railway_station"
                else "airport_terminal" if subcat == "airport_terminal"
                else "bus_stand" if subcat == "bus_stand"
                else "taxi_stand" if subcat == "taxi_stand"
                else "matador_stop" if subcat == "matador_stop"
                else "ebus_stop" if subcat == "ebus_stop"
                else "bus_stop"
            )
            self.transit_stops.append({
                "id": uid,
                "osm_id": osm_id,
                "stop_name": name,
                "hindi_name": tags.get("name:hi"),
                "latitude": rec["latitude"],
                "longitude": rec["longitude"],
                "stop_category": stop_cat,
                "transport_operators": tags.get("operator") or tags.get("network"),
                "nearby_landmarks": addr,
                "connected_destinations": None,
                "estimated_fare_note": "Fare not verified on OSM stop tag — check Transit Fare Decoder",
                "accessibility": tags.get("wheelchair"),
                "division": div,
                "district": d_name,
                "source": "OpenStreetMap",
                "source_url": rec["source_url"],
                "verification_status": "osm_sourced",
                "last_verified_at": self.now_iso,
            })

    def node(self, n):
        if not n.location.valid():
            return
        lon, lat = n.location.lon, n.location.lat
        if not self._in_jk_bbox(lon, lat):
            if self.ladakh_prep is None or not (75.5 <= lon <= 79.5 and 32.5 <= lat <= 35.8):
                return
        self._handle_poi("node", n.id, n.tags, lon, lat)

    def way(self, w):
        tags = w.tags
        hw = tags.get("highway")
        is_hw = hw in HIGHWAY_TYPES
        is_rail = tags.get("railway") == "rail"
        is_water = tags.get("waterway") in ("river", "canal", "stream", "drain") or tags.get("natural") == "water"
        is_bld = bool(tags.get("building"))
        is_lu = (
            tags.get("leisure") in ("park", "garden", "playground", "pitch", "sports_centre")
            or tags.get("landuse") in ("commercial", "retail", "residential", "industrial", "grass", "forest", "meadow")
            or tags.get("amenity") == "parking"
        )
        is_poi = any(
            k in tags
            for k in ("amenity", "healthcare", "shop", "tourism", "place", "aeroway", "railway", "public_transport", "office", "addr:housenumber")
        )
        if not (is_hw or is_rail or is_water or is_bld or is_lu or is_poi):
            return

        if not w.nodes or len(w.nodes) < 2:
            return
        n0 = w.nodes[0]
        if not n0.location.valid():
            return
        # Fast bbox reject in C++/float before building full coordinate list!
        n0_lon, n0_lat = n0.location.lon, n0.location.lat
        if not self._in_jk_bbox(n0_lon, n0_lat):
            if self.ladakh_prep is None or not self.ladakh_prep.contains(Point(n0_lon, n0_lat)):
                return

        coords = []
        for nd in w.nodes:
            if nd.location.valid():
                coords.append((round(nd.location.lon, 6), round(nd.location.lat, 6)))
        if len(coords) < 2:
            return

        mid_lon, mid_lat = coords[len(coords) // 2]
        mid_pt = Point(mid_lon, mid_lat)
        in_jk = self._in_jk_bbox(mid_lon, mid_lat) and self.jk_prep.contains(mid_pt)
        in_ladakh = (not in_jk) and (self.ladakh_prep is not None) and self.ladakh_prep.contains(mid_pt)
        if not (in_jk or in_ladakh):
            return

        # 1. Way-based POIs (buildings with hospital/school/station tags, parking, etc.)
        self._handle_poi("way", w.id, tags, mid_lon, mid_lat)

        # 2. Roads & Lanes
        hw = tags.get("highway")
        if hw in HIGHWAY_TYPES:
            oneway_tag = tags.get("oneway")
            is_oneway = oneway_tag in ("yes", "1", "-1") or tags.get("junction") == "roundabout"
            reverse_only = oneway_tag == "-1"
            foot_only = hw in ("footway", "path", "pedestrian", "steps", "cycleway")
            veh_access = (not foot_only) and tags.get("motor_vehicle") != "no" and tags.get("access") != "no"
            ped_access = hw not in ("motorway", "motorway_link") and tags.get("foot") != "no"

            road_name = tags.get("name:en") or tags.get("name") or tags.get("ref")
            try:
                max_spd = int(str(tags.get("maxspeed", "")).split()[0])
            except Exception:
                max_spd = (
                    60 if hw.startswith(("motorway", "trunk"))
                    else 45 if hw.startswith("primary")
                    else 35 if hw.startswith("secondary")
                    else 30 if hw.startswith("tertiary")
                    else 5 if foot_only
                    else 22
                )

            feat = {
                "type": "Feature",
                "properties": {
                    "id": f"osm-way-{w.id}",
                    "osm_id": w.id,
                    "road_name": road_name,
                    "road_name_hi": tags.get("name:hi"),
                    "road_category": hw,
                    "bridge": bool(tags.get("bridge") and tags.get("bridge") != "no"),
                    "tunnel": bool(tags.get("tunnel") and tags.get("tunnel") != "no"),
                    "one_way": is_oneway,
                    "road_direction": "reverse" if reverse_only else ("forward" if is_oneway else "both"),
                    "surface": tags.get("surface"),
                    "access_restrictions": tags.get("access"),
                    "pedestrian_accessible": ped_access,
                    "vehicle_accessible": veh_access,
                    "max_speed_kmh": max_spd,
                },
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[c[0], c[1]] for c in coords],
                },
            }

            if in_ladakh:
                self.ladakh_roads.append(feat)
                return

            self.roads.append(feat)
            if not road_name:
                self.unnamed_roads += 1
            if foot_only:
                self.pedestrian_roads += 1
            if feat["properties"]["bridge"]:
                self.bridge_roads += 1
            if feat["properties"]["tunnel"]:
                self.tunnel_roads += 1

            d_name, _div = self._find_district(mid_lon, mid_lat)
            if d_name:
                self.district_road_counts[d_name] = self.district_road_counts.get(d_name, 0) + 1

            if road_name:
                key = f"{road_name.lower()}::{hw}"
                agg = self.streets_agg.get(key)
                if agg:
                    agg["lat_sum"] += mid_lat
                    agg["lon_sum"] += mid_lon
                    agg["count"] += 1
                else:
                    self.streets_agg[key] = {
                        "id": f"st-{len(self.streets_agg) + 1}",
                        "name": road_name,
                        "name_hi": tags.get("name:hi"),
                        "road_category": hw,
                        "district": d_name,
                        "lat_sum": mid_lat,
                        "lon_sum": mid_lon,
                        "count": 1,
                    }
            return

        if in_ladakh:
            return

        # 3. Railways
        if tags.get("railway") == "rail":
            self.railways.append({
                "type": "Feature",
                "properties": {"id": f"osm-way-{w.id}", "name": tags.get("name")},
                "geometry": {"type": "LineString", "coordinates": [[c[0], c[1]] for c in coords]},
            })
            return

        # 4. Water (Rivers, Canals, Streams, Lakes)
        if tags.get("waterway") in ("river", "canal", "stream", "drain") or tags.get("natural") == "water":
            is_closed = len(coords) >= 4 and coords[0] == coords[-1] and tags.get("natural") == "water"
            self.water.append({
                "type": "Feature",
                "properties": {"id": f"osm-way-{w.id}", "name": tags.get("name")},
                "geometry": {
                    "type": "Polygon" if is_closed else "LineString",
                    "coordinates": [[[c[0], c[1]] for c in coords]] if is_closed else [[c[0], c[1]] for c in coords],
                },
            })
            return

        # 5. Buildings & Landuse / Parks
        is_closed = len(coords) >= 3
        if not is_closed:
            return
        ring = [[c[0], c[1]] for c in coords]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        if len(ring) < 4:
            return

        if tags.get("building"):
            self.buildings.append({
                "type": "Feature",
                "properties": {
                    "id": f"osm-bld-{w.id}",
                    "name": tags.get("name"),
                    "building_kind": classify_building_kind(tags),
                },
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            })
        elif (
            tags.get("leisure") in ("park", "garden", "playground", "pitch", "sports_centre")
            or tags.get("landuse") in ("commercial", "retail", "residential", "industrial", "grass", "forest", "meadow")
            or tags.get("amenity") == "parking"
        ):
            kind = (
                "park" if tags.get("leisure")
                else "parking" if tags.get("amenity") == "parking"
                else tags.get("landuse")
            )
            self.landuse.append({
                "type": "Feature",
                "properties": {"id": f"osm-lu-{w.id}", "name": tags.get("name"), "kind": kind},
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            })


def main():
    if not PBF_PATH.exists():
        print(f"[Error] Missing {PBF_PATH}", file=sys.stderr)
        sys.exit(1)

    print(f"[J&K Geofabrik] Pass 1: Extracting authoritative UT & District boundaries from {PBF_PATH.name}...")
    bc = BoundaryCollector()
    bc.apply_file(str(PBF_PATH), locations=True)

    # Assemble Jammu & Kashmir UT polygon (excluding Ladakh!)
    if bc.jk_ut_geoms:
        jk_poly = unary_union([g for _, g in bc.jk_ut_geoms])
    else:
        # Union of J&K districts if admin_level=4 wasn't closed
        jk_dists = [d["geom"] for d in bc.district_features if d["division"] in ("jammu", "kashmir")]
        jk_poly = unary_union(jk_dists) if jk_dists else Polygon([
            (JK_APPROX_BBOX[0], JK_APPROX_BBOX[1]),
            (JK_APPROX_BBOX[2], JK_APPROX_BBOX[1]),
            (JK_APPROX_BBOX[2], JK_APPROX_BBOX[3]),
            (JK_APPROX_BBOX[0], JK_APPROX_BBOX[3]),
        ])

    # ~3km border buffer for connected highway routing across state/UT transitions
    # Simplify clipping polygon to ~100m tolerance so point-in-polygon is 100x faster
    jk_buffered = jk_poly.buffer(0.03).simplify(0.001)
    jk_bounds = jk_buffered.bounds
    jk_prep = prep(jk_buffered)

    ladakh_prep = None
    if bc.ladakh_ut_geoms:
        ladakh_poly = unary_union([g for _, g in bc.ladakh_ut_geoms]).buffer(0.02).simplify(0.002)
        ladakh_prep = prep(ladakh_poly)

    district_preps = [
        (d["name"], d["division"], prep(d["geom"].simplify(0.002)))
        for d in bc.district_features
        if d["division"] in ("jammu", "kashmir")
    ]

    # Save administrative & district boundary GeoJSON for vector rendering
    boundary_features = []
    boundary_features.append({
        "type": "Feature",
        "properties": {"id": "ut-jk", "name": "Jammu & Kashmir", "admin_level": "4", "division": "ut"},
        "geometry": mapping(jk_poly.simplify(0.002)),
    })
    for d in bc.district_features:
        if d["division"] in ("jammu", "kashmir"):
            boundary_features.append({
                "type": "Feature",
                "properties": {
                    "id": f"dist-{d['osm_id']}",
                    "name": d["name"],
                    "name_hi": d["name_hi"],
                    "admin_level": d["admin_level"],
                    "division": d["division"],
                },
                "geometry": mapping(d["geom"].simplify(0.001)),
            })

    with open(OSM_DIR / "validated-boundaries.geojson", "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": boundary_features}, f)

    print(
        f"[J&K Geofabrik] Pass 2: Extracting complete roads, buildings, parks, water & POIs inside J&K UT (bounds={tuple(round(x, 3) for x in jk_bounds)})...",
        flush=True,
    )
    ext = JKDataExtractor(jk_prep, jk_bounds, district_preps, ladakh_prep)
    fp = (
        osmium.FileProcessor(str(PBF_PATH))
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
        .with_filter(osmium.filter.EmptyTagFilter())
        .with_filter(
            osmium.filter.KeyFilter(
                "highway", "building", "amenity", "healthcare", "shop", "tourism",
                "place", "aeroway", "railway", "public_transport", "waterway",
                "natural", "leisure", "landuse", "office", "addr:housenumber"
            )
        )
    )
    for obj in fp:
        if obj.is_node():
            ext.node(obj)
        elif obj.is_way():
            ext.way(obj)

    streets = [
        {
            "id": v["id"],
            "name": v["name"],
            "name_hi": v["name_hi"],
            "road_category": v["road_category"],
            "district": v["district"],
            "latitude": round(v["lat_sum"] / v["count"], 6),
            "longitude": round(v["lon_sum"] / v["count"], 6),
            "segment_count": v["count"],
            "source": "OpenStreetMap",
        }
        for v in ext.streets_agg.values()
    ]

    jammu_pois = sum(1 for p in ext.pois if p.get("division") == "jammu")
    kashmir_pois = sum(1 for p in ext.pois if p.get("division") == "kashmir")

    quality_report = {
        "generated_at": ext.now_iso,
        "source": "Geofabrik India Northern Zone OpenStreetMap Extract (ODbL)",
        "territory": "Jammu & Kashmir UT (Jammu Division + Kashmir Division; Ladakh UT separated)",
        "bbox": [round(x, 4) for x in jk_bounds],
        "divisions": {
            "jammu_division_pois": jammu_pois,
            "kashmir_division_pois": kashmir_pois,
            "ladakh_ut_optional_pois": len(ext.ladakh_pois),
        },
        "district_coverage": {
            d["name"]: {
                "division": d["division"],
                "road_segments": ext.district_road_counts.get(d["name"], 0),
                "pois": ext.district_poi_counts.get(d["name"], 0),
            }
            for d in bc.district_features
            if d["division"] in ("jammu", "kashmir")
        },
        "roads_summary": {
            "total_segments": len(ext.roads),
            "named_segments": len(ext.roads) - ext.unnamed_roads,
            "unnamed_segments": ext.unnamed_roads,
            "missing_street_names_pct": round((ext.unnamed_roads / max(1, len(ext.roads))) * 100, 1),
            "unique_named_streets": len(streets),
            "pedestrian_and_footpath_segments": ext.pedestrian_roads,
            "bridge_segments": ext.bridge_roads,
            "tunnel_segments": ext.tunnel_roads,
        },
        "buildings_and_landuse": {
            "building_footprints": len(ext.buildings),
            "parks_and_landuse_polygons": len(ext.landuse),
            "waterways_and_water_bodies": len(ext.water),
            "railway_lines": len(ext.railways),
        },
        "pois_summary": {
            "total_pois": len(ext.pois),
            "hospitals_and_pharmacies": len(ext.hospitals),
            "transit_stops": len(ext.transit_stops),
        },
        "known_gaps": [
            "Rural & inner-colony lanes in several J&K districts lack OSM name=* tags.",
            "Building footprint density in OSM is higher in central Jammu & Srinagar than rural tehsils.",
            "Many OSM POIs lack phone=* or opening_hours=* tags (marked unverified rather than fabricated).",
        ],
    }

    (OSM_DIR / "validated-pois.json").write_text(json.dumps(ext.pois), encoding="utf-8")
    (OSM_DIR / "validated-hospitals.json").write_text(json.dumps(ext.hospitals), encoding="utf-8")
    (OSM_DIR / "validated-transit-stops.json").write_text(json.dumps(ext.transit_stops), encoding="utf-8")
    (OSM_DIR / "validated-streets.json").write_text(json.dumps(streets), encoding="utf-8")
    (OSM_DIR / "validated-roads.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": ext.roads}), encoding="utf-8"
    )
    (OSM_DIR / "validated-buildings.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": ext.buildings}), encoding="utf-8"
    )
    (OSM_DIR / "validated-landuse.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": ext.landuse}), encoding="utf-8"
    )
    (OSM_DIR / "validated-water.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": ext.water}), encoding="utf-8"
    )
    (OSM_DIR / "validated-railways.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": ext.railways}), encoding="utf-8"
    )
    (OSM_DIR / "ladakh-optional-pois.json").write_text(json.dumps(ext.ladakh_pois), encoding="utf-8")
    (OSM_DIR / "ladakh-optional-roads.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": ext.ladakh_roads}), encoding="utf-8"
    )
    (OSM_DIR / "map-quality-report.json").write_text(json.dumps(quality_report, indent=2), encoding="utf-8")

    print(
        f"[J&K Geofabrik] DONE! POIs={len(ext.pois)} (Jammu={jammu_pois}, Kashmir={kashmir_pois}), "
        f"Hospitals={len(ext.hospitals)}, Stops={len(ext.transit_stops)}, Streets={len(streets)}, "
        f"Roads={len(ext.roads)}, Buildings={len(ext.buildings)}, Districts={len(district_preps)}"
    )


if __name__ == "__main__":
    main()
