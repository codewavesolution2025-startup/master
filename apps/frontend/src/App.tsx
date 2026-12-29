import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './store/auth.context';
import MainLayout from './layouts/MainLayout';
import LoginPage from './pages/auth/Login';
import DashboardPage from './pages/Dashboard';
import ArticlesPage from './pages/referentiels/Articles';
import FournisseursPage from './pages/referentiels/Fournisseurs';
import { SitesPage, ClientsPage, PostesChargePage } from './pages/referentiels/SitesClientsPostes';
import RessourcesPage from './pages/referentiels/Ressources';
import { StockActuelPage, AlertesStockPage } from './pages/stock/StockActuel';
import LotsPage from './pages/stock/Lots';
import MagasinsPage from './pages/stock/Magasins';
import SupervisionPage from './pages/production/Supervision';
import RobotiqueVirtuellePage from './pages/production/RobotiqueVirtuelle';
import OrdonnancementPage from './pages/production/Ordonnancement';
import ReplanificationPage from './pages/production/Replanification';
import { MouvementsPage, InventairesPage } from './pages/stock/MouvementsInventaires';
import DemandesAchatPage from './pages/achats/DemandesAchat';
import CommandesAchatPage from './pages/achats/CommandesAchat';
import { ReceptionsPage, MrpPage } from './pages/achats/ReceptionsMrp';
import OrdresFabricationPage from './pages/production/OrdresFabrication';
import ArretsPage from './pages/production/Arrets';
import { NomenclaturesPage, GammesPage } from './pages/production/NomenclaturesGammes';
import { PlansControlePage, ControlesReceptionPage } from './pages/qualite/PlansControles';
import NonConformitesPage from './pages/qualite/NonConformites';
import DeriveQualitePage from './pages/qualite/DeriveQualite';
import TableauVentesPage from './pages/ventes/TableauVentes';
import DevisPage from './pages/ventes/Devis';
import CommandesPage from './pages/ventes/Commandes';
import LivraisonsPage from './pages/ventes/Livraisons';
import FacturesPage from './pages/ventes/Factures';
import TarifsPage from './pages/ventes/Tarifs';
import { DashboardDirecteurPage, TrsPage, EcartsReportingPage } from './pages/reporting/Reporting';
import RhPage from './pages/rh/RhPage';
import DecisionsEconomiquesPage from './pages/production/DecisionsEconomiques';
import DeploiementsPage from './pages/admin/DeploiementsPage';

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />;
}

function RhRoute() {
  const { user } = useAuth();
  return ['ADMIN', 'DIRECTEUR'].includes(user?.role || '') ? <RhPage /> : <Navigate to="/dashboard" replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<PrivateRoute><MainLayout /></PrivateRoute>}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="referentiels/articles" element={<ArticlesPage />} />
        <Route path="referentiels/fournisseurs" element={<FournisseursPage />} />
        <Route path="referentiels/clients" element={<ClientsPage />} />
        <Route path="referentiels/sites" element={<SitesPage />} />
        <Route path="referentiels/postes-charge" element={<PostesChargePage />} />
        <Route path="referentiels/ressources" element={<RessourcesPage />} />
        <Route path="stock/actuel" element={<StockActuelPage />} />
        <Route path="stock/alertes" element={<AlertesStockPage />} />
        <Route path="stock/lots" element={<LotsPage />} />
        <Route path="stock/magasins" element={<MagasinsPage />} />
        <Route path="stock/mouvements" element={<MouvementsPage />} />
        <Route path="stock/inventaires" element={<InventairesPage />} />
        <Route path="achats/demandes" element={<DemandesAchatPage />} />
        <Route path="achats/commandes" element={<CommandesAchatPage />} />
        <Route path="achats/receptions" element={<ReceptionsPage />} />
        <Route path="achats/mrp" element={<MrpPage />} />
        <Route path="production/ordres" element={<OrdresFabricationPage />} />
        <Route path="production/nomenclatures" element={<NomenclaturesPage />} />
        <Route path="production/gammes" element={<GammesPage />} />
        <Route path="production/arrets" element={<ArretsPage />} />
        <Route path="production/supervision" element={<SupervisionPage />} />
        <Route path="production/robotique" element={<RobotiqueVirtuellePage />} />
        <Route path="production/ordonnancement" element={<OrdonnancementPage />} />
        <Route path="production/replanification" element={<ReplanificationPage />} />
        <Route path="production/decisions-economiques" element={<DecisionsEconomiquesPage />} />
        <Route path="qualite/plans" element={<PlansControlePage />} />
        <Route path="qualite/controles" element={<ControlesReceptionPage />} />
        <Route path="qualite/nc" element={<NonConformitesPage />} />
        <Route path="qualite/derive" element={<DeriveQualitePage />} />
        <Route path="ventes/tableau" element={<TableauVentesPage />} />
        <Route path="ventes/devis" element={<DevisPage />} />
        <Route path="ventes/commandes" element={<CommandesPage />} />
        <Route path="ventes/livraisons" element={<LivraisonsPage />} />
        <Route path="ventes/factures" element={<FacturesPage />} />
        <Route path="ventes/tarifs" element={<TarifsPage />} />
        {/* Anciennes adresses du module Expéditions */}
        <Route path="expeditions/commandes" element={<Navigate to="/ventes/commandes" replace />} />
        <Route path="expeditions/bl" element={<Navigate to="/ventes/livraisons" replace />} />
        <Route path="expeditions/bons-livraison" element={<Navigate to="/ventes/livraisons" replace />} />
        <Route path="reporting/dashboard" element={<DashboardDirecteurPage />} />
        <Route path="reporting/trs" element={<TrsPage />} />
        <Route path="reporting/ecarts" element={<EcartsReportingPage />} />
        <Route path="reporting/fournisseurs" element={<EcartsReportingPage />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
        <Route path="/rh" element={<RhRoute />} />
        <Route path="/admin/deploiements" element={<DeploiementsPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>;
}
