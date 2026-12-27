import { Router } from 'express';
import {
  getBootstrap,
  getConnectivity,
  getHealth,
  getHospitals,
  getNearbyPois,
  getOfflineManifest,
  getOfflineRegions,
  getPois,
  getQualityReport,
  getReports,
  getStreets,
  getTransitRoutes,
  getTransitStops,
  getVectorTile,
  postAiAssist,
  postReports,
  serveOfflineAsset,
} from '../controllers/apiController.js';

export const apiRouter = Router();

apiRouter.get('/health', getHealth);
apiRouter.get('/bootstrap', getBootstrap);

apiRouter.get('/pois', getPois);
apiRouter.get('/pois/nearby', getNearbyPois);
apiRouter.get('/hospitals', getHospitals);
apiRouter.get('/streets', getStreets);
apiRouter.get('/quality-report', getQualityReport);

apiRouter.get('/transit/stops', getTransitStops);
apiRouter.get('/transit/routes', getTransitRoutes);
apiRouter.get('/connectivity', getConnectivity);

apiRouter.get('/offline/manifest', getOfflineManifest);
apiRouter.get('/offline/regions', getOfflineRegions);
apiRouter.get('/offline/files/pmtiles/:filename', serveOfflineAsset('pmtiles'));
apiRouter.get('/offline/files/routing/:filename', serveOfflineAsset('routing'));

apiRouter.get('/tiles/:z/:x/:y.mvt', getVectorTile);

apiRouter.get('/reports', getReports);
apiRouter.post('/reports', postReports);
apiRouter.post('/sync', postReports);
apiRouter.post('/ai-assist', postAiAssist);
