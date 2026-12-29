import { BadRequestException, Body, Controller, ForbiddenException, Post, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CurrentUser, JwtUser, Roles } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { CreateDemandeAchatDto, DemandesAchatService } from '../achats/demandes/demandes-achat.module';
import { CreateOFDto, OrdresFabricationService } from '../production/ordres-fabrication/of.module';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { IsUuid } from '../common/validators/is-uuid';
import { ProductionInsightsService } from './production-insights.service';

export class ConfirmAiDaDto {
  @IsString() articleReference: string;
  @IsNumber() @Min(0.001) @Max(100000000) quantite: number;
  @IsString() @MaxLength(1000) justification: string;
  @IsOptional() @IsIn(['MANUELLE', 'ALERTE_STOCK', 'MRP']) origine?: 'MANUELLE' | 'ALERTE_STOCK' | 'MRP';
  @IsOptional() @IsUuid() siteId?: string;
}

export class ConfirmAiOfDto {
  @IsString() articleReference: string;
  @IsNumber() @Min(0.001) @Max(100000000) quantite: number;
  @IsOptional() @IsDateString() dateDebut?: string;
  @IsOptional() @IsDateString() dateFin?: string;
  @IsOptional() @IsUuid() siteId?: string;
}

// Tables autorisées en lecture
const READ_QUERIES = {
  stock_actuel: `SELECT reference, designation, ROUND(stock_disponible::numeric, 2) AS stock_disponible, ROUND(stock_mini::numeric, 2) AS stock_mini, unite_mesure FROM mv_stock_actuel WHERE site_id = $1 ORDER BY stock_disponible LIMIT 100`,
  ordres_fabrication: `SELECT o.reference, a.reference AS article, a.designation, o.statut, o.quantite_prevue, o.date_debut_prevue, o.date_fin_prevue FROM ordres_fabrication o JOIN articles a ON a.id = o.article_id WHERE o.site_id = $1 ORDER BY o.date_fin_prevue NULLS LAST LIMIT 100`,
  retards_production: `SELECT o.reference, a.reference AS article, a.designation, o.statut, o.date_fin_prevue, CURRENT_DATE - o.date_fin_prevue AS jours_retard FROM ordres_fabrication o JOIN articles a ON a.id = o.article_id WHERE o.site_id = $1 AND o.statut IN ('LANCE','EN_COURS') AND o.date_fin_prevue < CURRENT_DATE ORDER BY o.date_fin_prevue LIMIT 100`,
  demandes_achat: `SELECT da.reference, a.reference AS article, a.designation, da.quantite, da.statut, da.origine, da.date_souhaitee, da.created_at FROM demandes_achat da JOIN articles a ON a.id = da.article_id WHERE da.site_id = $1 ORDER BY da.created_at DESC LIMIT 100`,
  commandes_achat: `SELECT c.reference, f.raison_sociale AS fournisseur, c.statut, c.date_commande, c.date_livraison_prev FROM commandes_achat c JOIN fournisseurs f ON f.id = c.fournisseur_id WHERE c.site_livraison_id = $1 ORDER BY c.date_commande DESC LIMIT 100`,
  lots_dluo: `SELECT l.numero, a.reference AS article, a.designation, l.date_dluo, l.quantite_initiale FROM lots l JOIN articles a ON a.id = l.article_id WHERE l.site_id = $1 AND l.statut = 'DISPONIBLE' AND l.date_dluo BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days' ORDER BY l.date_dluo LIMIT 100`,
  machines_connectees: `
    SELECT m.code AS machine, m.nom, c.protocole,
           CASE WHEN c.actif AND c.derniere_communication >= NOW() - INTERVAL '60 seconds'
                THEN c.etat_courant ELSE 'HORS_LIGNE' END AS etat_observe,
           c.alarme_courante AS alarme,
           c.derniere_communication,
           ROUND(c.cadence_nominale::numeric, 1) AS cadence_nominale_pieces_h,
           COALESCE(h.bonnes, 0) AS pieces_bonnes_1h,
           COALESCE(h.rebuts, 0) AS rebuts_1h,
           CASE WHEN COALESCE(h.bonnes, 0) + COALESCE(h.rebuts, 0) > 0
                THEN ROUND((100.0 * h.rebuts / (h.bonnes + h.rebuts))::numeric, 1)
                ELSE 0 END AS taux_rebut_1h_pct,
           COALESCE(ar.arret_min, 0) AS minutes_arret_aujourdhui,
           op.of_reference, op.numero_op, op.operation
    FROM connexions_machine c
    JOIN machines m ON m.id = c.machine_id
    JOIN postes_charge p ON p.id = m.poste_charge_id
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(e.quantite_bonne), 0) AS bonnes,
             COALESCE(SUM(e.quantite_rebut), 0) AS rebuts
      FROM evenements_machine e
      WHERE e.machine_id = m.id AND e.horodatage >= NOW() - INTERVAL '1 hour'
    ) h ON true
    LEFT JOIN LATERAL (
      SELECT ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM
        (COALESCE(a.date_fin, NOW()) - GREATEST(a.date_debut, date_trunc('day', NOW())))) / 60), 0)::numeric, 1) AS arret_min
      FROM arrets_production a
      WHERE a.machine_id = m.id AND COALESCE(a.date_fin, NOW()) > date_trunc('day', NOW())
    ) ar ON true
    LEFT JOIN LATERAL (
      SELECT f.reference AS of_reference, o.numero_op, o.libelle AS operation
      FROM of_operations o JOIN ordres_fabrication f ON f.id = o.of_id
      WHERE o.statut = 'EN_COURS'
        AND (o.machine_id = m.id OR (o.machine_id IS NULL AND o.poste_charge_id = m.poste_charge_id))
      ORDER BY (o.machine_id = m.id) DESC NULLS LAST, o.date_debut_reelle DESC NULLS LAST
      LIMIT 1
    ) op ON true
    WHERE p.site_id = $1
    ORDER BY m.code
  `,
} as const;
type ReadQueryName = keyof typeof READ_QUERIES;

function parseToolInput(input: unknown): Record<string, any> {
  return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, any> : {};
}

function visibleText(content: any[]): string {
  return content
    .filter((block: any) => block.type === 'text' && typeof block.text === 'string')
    .map((block: any) => block.text
      .replace(/^[\s\S]*?<\/think>\s*/i, '')
      .replace(/<think>[\s\S]*$/i, '')
      .trim())
    .filter(Boolean)
    .join('\n');
}

function parseOfProposalRequest(prompt: string): { requested: boolean; articleReference?: string; quantite?: number; siteCode?: string } {
  const requested = /\b(?:cr[eé]e(?:r|z)?|pr[eé]pare(?:r|z)?|lance(?:r|z)?)\b[\s\S]{0,40}\b(?:of|ordre\s+de\s+fabrication)\b/i.test(prompt);
  if (!requested) return { requested: false };

  const articleReference = prompt.match(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/)?.[0];
  const quantityText = prompt.match(/\bquantit[eé]\s*(?:de|:)?\s*(\d+(?:[.,]\d+)?)|\b(\d+(?:[.,]\d+)?)\s*(?:unit[eé]s?|pi[eè]ces?|pce|pcs)\b/i);
  const rawQuantity = quantityText?.[1] || quantityText?.[2];
  const quantite = rawQuantity ? Number(rawQuantity.replace(',', '.')) : undefined;
  const siteMatch = prompt.match(/\b(d[eé]p[oô]t|usine)\s*[- ]?\s*([A-Z])\b/i);
  const siteCode = siteMatch ? `${siteMatch[1].toLowerCase().startsWith('d') ? 'DEPOT' : 'USINE'}-${siteMatch[2].toUpperCase()}` : undefined;
  return { requested: true, articleReference, quantite: Number.isFinite(quantite) && quantite! > 0 ? quantite : undefined, siteCode };
}

@Controller('ai')
export class AiController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly demandesAchat: DemandesAchatService,
    private readonly ordresFabrication: OrdresFabricationService,
    private readonly productionInsights: ProductionInsightsService,
  ) {}

  // ── Endpoint alertes proactives ─────────────────────────────
  @UseGuards(AuthGuard('jwt'))
  @Get('alertes')
  async getAlertes(@CurrentUser() user: JwtUser) {
    const alertes: any[] = [];
    const siteId = user.siteId;
    if (!siteId && user.role !== UserRole.ADMIN) return { alertes, total: 0, timestamp: new Date() };

    // Ruptures de stock
    const ruptures = await this.dataSource.query(`
      SELECT reference, designation, ROUND(stock_disponible::numeric,2) as dispo,
             ROUND(stock_mini::numeric,2) as mini, unite_mesure
      FROM mv_stock_actuel WHERE stock_disponible <= 0 AND ($1::uuid IS NULL OR site_id = $1)
    `, [siteId]);
    for (const r of ruptures) {
      alertes.push({
        type: 'RUPTURE', severity: 'critical',
        message: `🚨 RUPTURE : ${r.reference} — ${r.designation} (stock: ${r.dispo} ${r.unite_mesure}, mini: ${r.mini})`,
        action: `Créer une demande d'achat pour ${r.reference}`,
      });
    }

    // Stocks critiques
    const critiques = await this.dataSource.query(`
      SELECT reference, designation, ROUND(stock_disponible::numeric,2) as dispo,
             ROUND(stock_mini::numeric,2) as mini, unite_mesure
      FROM mv_stock_actuel WHERE stock_disponible > 0 AND stock_disponible <= stock_mini AND ($1::uuid IS NULL OR site_id = $1)
    `, [siteId]);
    for (const c of critiques) {
      alertes.push({
        type: 'CRITIQUE', severity: 'warning',
        message: `⚠️ Stock critique : ${c.reference} — ${c.dispo}/${c.mini} ${c.unite_mesure}`,
        action: `Réapprovisionner ${c.reference} rapidement`,
      });
    }

    // DLUO dans 30 jours
    const dluo = await this.dataSource.query(`
      SELECT l.numero, a.reference, a.designation, l.date_dluo,
             (l.date_dluo - CURRENT_DATE) as jours_restants
      FROM lots l JOIN articles a ON a.id = l.article_id
      WHERE l.statut = 'DISPONIBLE' AND ($1::uuid IS NULL OR l.site_id = $1) AND l.date_dluo IS NOT NULL
        AND l.date_dluo <= CURRENT_DATE + INTERVAL '30 days'
        AND l.date_dluo >= CURRENT_DATE
      ORDER BY l.date_dluo
    `, [siteId]);
    for (const d of dluo) {
      alertes.push({
        type: 'DLUO', severity: d.jours_restants <= 7 ? 'critical' : 'warning',
        message: `📅 DLUO dans ${d.jours_restants}j : lot ${d.numero} — ${d.reference} (${d.date_dluo?.toString()?.slice(0,10)})`,
        action: `Utiliser ou rebuter le lot ${d.numero}`,
      });
    }

    // NC ouvertes critiques
    const ncs = await this.dataSource.query(`
      SELECT nc.reference, nc.severite, nc.description, a.reference as article
      FROM non_conformites nc LEFT JOIN articles a ON a.id = nc.article_id
      WHERE nc.statut NOT IN ('CLOTUREE') AND nc.severite IN ('CRITIQUE','MAJEURE')
        AND ($1::uuid IS NULL OR nc.of_id IN (SELECT id FROM ordres_fabrication WHERE site_id = $1))
      ORDER BY nc.created_at
    `, [siteId]);
    for (const n of ncs) {
      alertes.push({
        type: 'NC', severity: n.severite === 'CRITIQUE' ? 'critical' : 'warning',
        message: `🔴 NC ${n.severite} ouverte : ${n.reference} — ${n.article} — ${n.description?.substring(0,60)}`,
        action: 'Traiter la non-conformité en urgence',
      });
    }

    // OF en retard
    const ofs = await this.dataSource.query(`
      SELECT of2.reference, a.reference as article, of2.date_fin_prevue,
             (CURRENT_DATE - of2.date_fin_prevue) as jours_retard
      FROM ordres_fabrication of2 JOIN articles a ON a.id = of2.article_id
      WHERE of2.statut IN ('LANCE','EN_COURS') AND of2.date_fin_prevue < CURRENT_DATE
        AND ($1::uuid IS NULL OR of2.site_id = $1)
    `, [siteId]);
    for (const o of ofs) {
      alertes.push({
        type: 'RETARD_OF', severity: 'warning',
        message: `🏭 OF en retard : ${o.reference} — ${o.article} (${o.jours_retard}j de retard)`,
        action: `Relancer ou replanifier l'OF ${o.reference}`,
      });
    }

    return { alertes, total: alertes.length, timestamp: new Date() };
  }

  // ── Endpoint chat principal ─────────────────────────────────
  @UseGuards(AuthGuard('jwt'))
  @Post('actions/demande-achat')
  @UseGuards(AuthGuard('jwt'))
  @Roles(UserRole.ADMIN, UserRole.GEST_STOCK, UserRole.RESP_ACHATS, UserRole.RESP_PROD)
  async confirmerDemandeAchat(@Body() body: ConfirmAiDaDto, @CurrentUser() user: JwtUser) {
    const siteId = this.sitePourAction(body.siteId, user);
    const [article] = await this.dataSource.query(
      'SELECT id FROM articles WHERE reference = $1 AND actif = true LIMIT 1',
      [body.articleReference],
    );
    if (!article) throw new BadRequestException('Article actif introuvable');
    const [site] = await this.dataSource.query('SELECT id FROM sites WHERE id = $1', [siteId]);
    if (!site) throw new BadRequestException('Site introuvable');
    return this.demandesAchat.create({
      articleId: article.id, siteId, quantite: body.quantite,
      justification: body.justification, origine: body.origine || 'MANUELLE',
    }, user.id);
  }

  @Post('actions/ordre-fabrication')
  @UseGuards(AuthGuard('jwt'))
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.DIRECTEUR)
  async confirmerOrdreFabrication(@Body() body: ConfirmAiOfDto, @CurrentUser() user: JwtUser) {
    const siteId = this.sitePourAction(body.siteId, user);
    const [article] = await this.dataSource.query(
      'SELECT id FROM articles WHERE reference = $1 AND actif = true LIMIT 1',
      [body.articleReference],
    );
    if (!article) throw new BadRequestException('Article actif introuvable');
    const [site] = await this.dataSource.query('SELECT id FROM sites WHERE id = $1', [siteId]);
    if (!site) throw new BadRequestException('Site introuvable');
    return this.ordresFabrication.createPreparedDraft({
      articleId: article.id, siteId, quantitePrevue: body.quantite,
      dateDebutPrevue: body.dateDebut, dateFinPrevue: body.dateFin,
      priorite: 3, confirmer: false,
    }, user.id);
  }

  private sitePourAction(siteDemande: string | undefined, user: JwtUser): string {
    if (user.role !== UserRole.ADMIN && siteDemande && siteDemande !== user.siteId) {
      throw new ForbiddenException('Vous ne pouvez créer une action que sur votre site');
    }
    const siteId = user.role === UserRole.ADMIN ? siteDemande || user.siteId : user.siteId;
    if (!siteId) throw new BadRequestException('Sélectionnez un site avant de confirmer cette action');
    return siteId;
  }

  @Post('chat')
  @UseGuards(AuthGuard('jwt'))
  async chat(@Body() body: {
    messages: any[];
    system: string;
    module?: string;
    memory?: string;
  }, @CurrentUser() user: JwtUser) {
    const aiBaseUrl = (process.env.AI_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
    const isLocalOllama = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(aiBaseUrl);
    const incoming = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
    const derniereQuestion = [...incoming].reverse().find((m: any) => m.role === 'user' && typeof m.content === 'string')?.content || '';
    if (/\b(?:analyse|analyser|priorit[eé]s?|diagnostic)\b[\s\S]{0,40}\bmaintenance\b/i.test(derniereQuestion)) {
      try {
        const rapport = await this.productionInsights.maintenance(user);
        const lignes = rapport.machines.map(m => `${m.code} (${m.protocole === 'SIMULATEUR' ? 'simulé' : 'automate'}) · ${m.priorite} · ${m.mesures.defauts7j} défaut(s) sur 7 jours. ${m.raisons.map(r => `${r.constat} ${r.verification}`).join(' ')}`);
        return { content: `Priorités de contrôle maintenance, calculées à ${rapport.calculeLe}.\n${lignes.join('\n') || 'Aucune machine disponible pour ce site.'}\nCes priorités ne prédisent pas une panne.`, actions: [] };
      } catch { return { content: 'Analyse de maintenance indisponible pour votre site.', actions: [] }; }
    }
    // Les analyses chiffrées restent disponibles même sans fournisseur de langage.
    if (/\b(?:analyse|analyser|pr[eé]dis|pr[eé]vision|estime|estimation)\b[\s\S]{0,55}\b(?:tendances?|production|cadence|rebuts?|machines?|fin)\b/i.test(derniereQuestion) &&
        !/\b(?:cr[eé]er|cr[eé]e|pr[eé]parer|lancer)\b/i.test(derniereQuestion)) {
      try {
        const rapport = await this.productionInsights.analyser(user);
        const lignes = rapport.machines.map(m => {
          const titre = `${m.code} (${m.protocole === 'SIMULATEUR' ? 'simulé' : 'automate'})`;
          const constats = m.statut === 'HISTORIQUE_INSUFFISANT'
            ? `Historique insuffisant (${m.minutesReference} min de référence, ${m.minutesRecentes} min récentes avec comptage).`
            : m.signaux.length ? m.signaux.map(s => `${s.observation} Référence ${s.reference} ${s.unite}, récent ${s.recent} ${s.unite}. ${s.action}`).join(' ') : 'Aucune dérive détectée sur les intervalles comparables.';
          return `${titre} · ${constats}${m.heuresRestantes != null ? ` Fin estimée à cadence constante dans ${m.heuresRestantes} h.` : ''}`;
        });
        return { content: `Analyse des 60 minutes de référence et des 15 minutes récentes, calculée à ${rapport.calculeLe}.\n${lignes.join('\n') || 'Aucune machine disponible pour ce site.'}`, actions: [] };
      } catch { return { content: 'Analyse indisponible pour votre site. Vérifiez votre accès et réessayez.', actions: [] }; }
    }

    if (isLocalOllama) {
      const lastUserPrompt = [...incoming].reverse().find((message: any) => message.role === 'user' && typeof message.content === 'string')?.content || '';
      const ofRequest = parseOfProposalRequest(lastUserPrompt);
      if (ofRequest.requested) {
        if (!ofRequest.articleReference || !ofRequest.quantite) {
          const missing = [!ofRequest.articleReference ? 'la référence article' : '', !ofRequest.quantite ? 'la quantité' : ''].filter(Boolean).join(' et ');
          return { content: `Pour préparer la proposition d’OF, indiquez ${missing}.`, actions: [] };
        }
        let siteId = user.siteId || undefined;
        if (ofRequest.siteCode) {
          const [site] = await this.dataSource.query('SELECT id FROM sites WHERE code = $1 AND actif = true LIMIT 1', [ofRequest.siteCode]);
          if (!site) return { content: `Le site ${ofRequest.siteCode} est introuvable ou inactif.`, actions: [] };
          if (user.role !== UserRole.ADMIN && user.siteId !== site.id) {
            return { content: 'Vous ne pouvez pas préparer un OF sur ce site avec votre compte.', actions: [] };
          }
          siteId = site.id;
        }
        if (!siteId) {
          const sites = await this.dataSource.query('SELECT code, nom FROM sites WHERE actif = true ORDER BY code');
          const liste = sites.map((site: any) => `${site.code} (${site.nom})`).join(', ');
          return { content: `Indiquez le site pour cet OF. Sites actifs : ${liste}.`, actions: [] };
        }
        const [article] = await this.dataSource.query(`
          SELECT id, reference, designation, unite_mesure,
                 fn_nomenclature_par_defaut(id) AS nomenclature_id
          FROM articles WHERE reference = $1 AND actif = true LIMIT 1
        `, [ofRequest.articleReference]);
        if (!article) return { content: `L’article actif ${ofRequest.articleReference} est introuvable.`, actions: [] };
        if (!article.nomenclature_id) return { content: `${ofRequest.articleReference} n’a pas de nomenclature active : créez-en une dans Production › Nomenclatures avant de préparer l’OF.`, actions: [] };
        const [site] = await this.dataSource.query('SELECT code, nom FROM sites WHERE id = $1', [siteId]);
        const proposal = {
          articleReference: ofRequest.articleReference,
          articleId: article.id,
          designation: article.designation,
          unite: article.unite_mesure,
          nomenclatureVersionId: article.nomenclature_id,
          quantite: ofRequest.quantite,
          siteId,
          siteCode: site?.code,
          siteNom: site?.nom,
        };
        const siteDescription = ofRequest.siteCode ? `sur le site ${ofRequest.siteCode}` : 'sur votre site';
        return {
          content: `Proposition d’OF préparée pour ${proposal.articleReference}, quantité ${proposal.quantite}, ${siteDescription}. Vérifiez les détails puis confirmez pour l’enregistrer.`,
          actions: [{ type: 'CONFIRM_OF', data: proposal }],
        };
      }
    }

    const tools = [
      {
        name: 'analyse_maintenance',
        description: 'Consulte les priorités de contrôle maintenance, leurs raisons et les défauts observés sur le site autorisé. Lecture seule.',
        input_schema: { type: 'object', properties: {}, required: [] },
      },
      {
        name: 'analyse_production',
        description: 'Analyse statistique explicable des tendances de cadence et de rebut des machines du site autorisé, avec historique disponible et estimation conditionnelle de fin. Lecture seule.',
        input_schema: { type: 'object', properties: {}, required: [] },
      },
      {
        name: 'query_database',
        description: 'Consulte un rapport prédéfini en lecture seule et limité au site autorisé. Pour les machines, utilise machines_connectees afin de lire leurs signaux automate, états, alarmes, production, rebuts, arrêts et opération active. Ne fournissez jamais de SQL.',
        input_schema: { type: 'object', properties: { query: { type: 'string', enum: Object.keys(READ_QUERIES) } }, required: ['query'] },
      },
      {
        name: 'create_demande_achat',
        description: 'Prépare une proposition de demande d’achat qui devra être confirmée explicitement par l’utilisateur.',
        input_schema: { type: 'object', properties: {
          article_reference: { type: 'string' }, quantite: { type: 'number' }, justification: { type: 'string' },
          origine: { type: 'string', enum: ['MANUELLE', 'ALERTE_STOCK', 'MRP'] },
        }, required: ['article_reference', 'quantite', 'justification', 'origine'] },
      },
      {
        name: 'generate_report',
        description: 'Génère un fichier Excel ou Word téléchargeable avec les données réelles de la base.',
        input_schema: { type: 'object', properties: {
          format: { type: 'string', enum: ['excel', 'word'] }, type: { type: 'string', enum: ['dashboard'] },
        }, required: ['format'] },
      },
      {
        name: 'create_ordre_fabrication',
        description: 'Prépare une proposition d’ordre de fabrication qui devra être confirmée explicitement par l’utilisateur.',
        input_schema: { type: 'object', properties: {
          article_reference: { type: 'string' }, quantite: { type: 'number' },
          date_debut: { type: 'string' }, date_fin: { type: 'string' },
        }, required: ['article_reference', 'quantite'] },
      },
    ];

    const systemPrompt = `Tu es un assistant de Smart Manufacturing intégré à un ERP industriel. Tu peux consulter uniquement les rapports prédéfinis fournis par le serveur, y compris les signaux réels ou simulés des machines connectées.
Règles : pour analyser l'atelier, appelle machines_connectees et utilise analyse_production pour les tendances et estimations ; fonde chaque constat sur ses données et précise leur fenêtre temporelle ; distingue un signal simulateur d'une connexion automate si le protocole est indiqué ; ne présente pas une alarme comme un diagnostic de cause racine ; propose des vérifications opérateur ; indique clairement quand une donnée n’est pas disponible et présente les estimations comme conditionnelles ; toute création reste une proposition soumise à confirmation explicite ; réponds en français et distingue les chiffres observés des recommandations.`;

    let apiMessages = incoming
      .filter((m: any) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m: any) => ({ role: m.role, content: m.content.slice(0, 4000) }));

    let finalResponse = '';
    const actions: any[] = [];

    for (let i = 0; i < 8; i++) {
      const res = await fetch(`${aiBaseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'claude-sonnet-4-5',
          max_tokens: 2000,
          system: systemPrompt,
          tools,
          ...(!isLocalOllama ? { tool_choice: { type: 'auto' } } : {}),
          ...(isLocalOllama ? { thinking: { type: 'disabled' } } : {}),
          messages: apiMessages,
        }),
      });

      if (!res.ok) throw new Error(`Anthropic error: ${await res.text()}`);
      const data = await res.json() as any;

      if (data.stop_reason === 'tool_use') {
        const toolUses = data.content.filter((b: any) => b.type === 'tool_use');

        const toolResults = await Promise.all(toolUses.map(async (toolUse: any) => {
          const input = parseToolInput(toolUse.input);
          let result: any;
          if (toolUse.name === 'analyse_maintenance') {
            try { result = await this.productionInsights.maintenance(user); }
            catch { result = { error: 'Analyse indisponible pour ce site' }; }
          } else if (toolUse.name === 'analyse_production') {
            try { result = await this.productionInsights.analyser(user); }
            catch { result = { error: 'Analyse indisponible pour ce site' }; }
          } else if (toolUse.name === 'query_database') {
            const query = input.query as ReadQueryName;
            const sql = Object.prototype.hasOwnProperty.call(READ_QUERIES, query) ? READ_QUERIES[query] : undefined;
            if (!sql) result = { error: 'Rapport non autorisé' };
            else if (!user.siteId && user.role !== UserRole.ADMIN) result = { error: 'Aucun site n’est associé à ce compte' };
            else if (!user.siteId) result = { error: 'Sélectionnez un site pour consulter les données' };
            else {
              try { result = await this.dataSource.query(sql, [user.siteId]); }
              catch { result = { error: 'Impossible de lire ce rapport' }; }
            }
          } else if (toolUse.name === 'create_demande_achat') {
            const proposal = {
              articleReference: String(input.article_reference || '').slice(0, 100),
              quantite: Number(input.quantite), justification: String(input.justification || '').slice(0, 1000),
              origine: ['MANUELLE', 'ALERTE_STOCK', 'MRP'].includes(input.origine) ? input.origine : 'MANUELLE',
              siteId: user.siteId || undefined,
            };
            result = { requiresConfirmation: true, proposal };
            actions.push({ type: 'CONFIRM_DA', data: proposal });
          } else if (toolUse.name === 'create_ordre_fabrication') {
            const proposal = {
              articleReference: String(input.article_reference || '').slice(0, 100),
              quantite: Number(input.quantite), dateDebut: input.date_debut, dateFin: input.date_fin,
              siteId: user.siteId || undefined,
            };
            result = { requiresConfirmation: true, proposal };
            actions.push({ type: 'CONFIRM_OF', data: proposal });
          } else if (toolUse.name === 'generate_report') {
            const format = input.format === 'word' ? 'word' : 'excel';
            const downloadUrl = `/api/v1/ai/report/${format}?type=dashboard`;
            result = { success: true, downloadUrl, format };
            actions.push({ type: 'REPORT_GENERATED', data: { downloadUrl, format } });
          } else result = { error: 'Outil non autorisé' };
          return { type: 'tool_result', tool_use_id: toolUse.id, content: JSON.stringify(result) };
        }));

        apiMessages = [
          ...apiMessages,
          { role: 'assistant', content: data.content },
          { role: 'user', content: toolResults },
        ];
        continue;
      }

      finalResponse = visibleText(data.content);
      break;
    }

    return {
      content: finalResponse || 'Désolé, je n\'ai pas pu générer une réponse.',
      actions,
    };
  }
}
