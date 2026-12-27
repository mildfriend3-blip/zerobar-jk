-- PostGIS Vector Tile (ST_AsMVT) helper function for Martin or Express tile endpoint
CREATE OR REPLACE FUNCTION get_zerobar_mvt_tile(z integer, x integer, y integer)
RETURNS bytea AS $$
DECLARE
  mvt bytea;
  tile_bbox geometry := ST_TileEnvelope(z, x, y);
BEGIN
  SELECT
    COALESCE(
      (SELECT ST_AsMVT(q, 'roads', 4096, 'geom') FROM (
        SELECT id, road_name, road_category, one_way, surface,
               ST_AsMVTGeom(geom_3857, tile_bbox, 4096, 64, true) AS geom
        FROM roads
        WHERE ST_Intersects(geom_3857, tile_bbox)
      ) q),
      ''::bytea
    ) ||
    COALESCE(
      (SELECT ST_AsMVT(q, 'pois', 4096, 'geom') FROM (
        SELECT id, name, name_hi, category, subcategory, verification_status,
               ST_AsMVTGeom(geom_3857, tile_bbox, 4096, 64, true) AS geom
        FROM poi
        WHERE ST_Intersects(geom_3857, tile_bbox)
      ) q),
      ''::bytea
    ) ||
    COALESCE(
      (SELECT ST_AsMVT(q, 'hospitals', 4096, 'geom') FROM (
        SELECT id, hospital_name, hospital_type, emergency_available, verification_status,
               ST_AsMVTGeom(geom_3857, tile_bbox, 4096, 64, true) AS geom
        FROM hospitals
        WHERE ST_Intersects(geom_3857, tile_bbox)
      ) q),
      ''::bytea
    ) ||
    COALESCE(
      (SELECT ST_AsMVT(q, 'transit_stops', 4096, 'geom') FROM (
        SELECT id, stop_name, hindi_name, stop_category, verification_status,
               ST_AsMVTGeom(geom_3857, tile_bbox, 4096, 64, true) AS geom
        FROM transit_stops
        WHERE ST_Intersects(geom_3857, tile_bbox)
      ) q),
      ''::bytea
    )
  INTO mvt;

  RETURN mvt;
END;
$$ LANGUAGE plpgsql STABLE PARALLEL SAFE;
