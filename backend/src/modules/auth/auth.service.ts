import { Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import * as jwt from 'jsonwebtoken';
import { sql } from 'kysely';
import { DatabaseService } from '../../config/database.service';

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
if (!GOOGLE_CLIENT_ID) throw new Error('GOOGLE_CLIENT_ID environment variable is required. Set it in backend/.env');
const SUPER_ADMIN_EMAIL = 'benoit@hello-pomelo.com';
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET environment variable is required. Set it in backend/.env');
// 7 jours — équilibre entre sécurité et confort. Les 120 collabs ne se reconnectent
// qu'une fois par semaine. Si compromis, faire tourner JWT_SECRET invalidera tout.
const JWT_EXPIRY = '7d';

@Injectable()
export class AuthService {
  private googleClient: OAuth2Client;

  constructor(private database: DatabaseService) {
    this.googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);
  }

  /** Lit le mapping domaine → bu_id depuis settings. Vide si non configuré. */
  private async getPartnerDomains(): Promise<Record<string, string>> {
    const row = await this.database.db
      .selectFrom('settings')
      .select('value')
      .where('key', '=', 'partner_domains')
      .executeTakeFirst();
    const val = row?.value;
    if (!val || typeof val !== 'object' || Array.isArray(val)) return {};
    // Normalise les clés en lowercase sans @ initial pour matcher proprement.
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(val)) {
      const dom = String(k).toLowerCase().replace(/^@+/, '');
      if (dom && typeof v === 'string') out[dom] = v;
    }
    return out;
  }

  /** Verify Google credential and issue app JWT */
  async login(googleCredential: string) {
    // Verify Google JWT server-side
    let payload: any;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: googleCredential,
        audience: GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch (e) {
      throw new UnauthorizedException('Token Google invalide');
    }

    if (!payload?.email) throw new UnauthorizedException('Email manquant dans le token');

    const emailLower = payload.email.toLowerCase();
    const domain = emailLower.split('@')[1] || '';
    const isPomelo = domain === 'hello-pomelo.com';
    const partnerDomains = await this.getPartnerDomains();
    const partnerBuId = partnerDomains[domain] || null;
    const isPartnerDomain = !!partnerBuId;

    // Only accept @hello-pomelo.com and configured partner domains
    if (!isPomelo && !isPartnerDomain) {
      throw new UnauthorizedException('Domaine non autorise. Contactez votre administrateur.');
    }

    // Find collaborateur by email (case-insensitive). Kysely n'a pas de .ilike
    // générique — on utilise une comparaison lowered des deux côtés.
    let collab = await this.database.db
      .selectFrom('collaborateurs')
      .select(['id', 'email', 'prenom', 'nom', 'is_admin', 'photo_url', 'type'])
      .where(sql<boolean>`lower(${sql.ref('email')}) = ${emailLower}`)
      .executeTakeFirst();

    if (!collab) {
      // Auto-provision partenaire : Google nous donne un vrai nom et une BU
      // déductible du domaine, l'admin finalisera la fiche s'il le souhaite.
      if (isPartnerDomain) {
        const givenName: string = (payload.given_name || payload.name?.split(' ')[0] || '').trim() || 'Partenaire';
        const familyName: string = (payload.family_name || payload.name?.split(' ').slice(1).join(' ') || '').trim() || emailLower.split('@')[0];
        const inserted = await this.database.db
          .insertInto('collaborateurs')
          .values({
            prenom: givenName,
            nom: familyName,
            poste: 'Partenaire',
            email: payload.email,
            photo_url: payload.picture || null,
            bu_id: partnerBuId,
            type: 'partenaire',
          } as any)
          .returning(['id', 'email', 'prenom', 'nom', 'is_admin', 'photo_url', 'type'])
          .executeTakeFirstOrThrow();
        collab = inserted;
      } else {
        throw new UnauthorizedException(`Aucun collaborateur pour ${payload.email}`);
      }
    }

    const isPartner = collab.type === 'partenaire';
    // Un partenaire ne peut jamais être admin, même si la colonne is_admin
    // avait été flippée par erreur en base.
    const isSuperAdmin = !isPartner && emailLower === SUPER_ADMIN_EMAIL;
    const isAdmin = !isPartner && (isSuperAdmin || collab.is_admin === true);

    // Save Google photo if available, et pour un partenaire, rafraîchir
    // prenom/nom depuis Google si l'une des deux valeurs stockées ressemble à
    // un placeholder tronqué (une seule lettre, ou "lettre + point"). C'est
    // ce qu'un import initial depuis une liste d'adresses mail aura produit ;
    // Google renvoie le vrai nom complet, on remplace.
    const updates: Record<string, any> = {};
    if (payload.picture && payload.picture !== collab.photo_url) {
      updates.photo_url = payload.picture;
    }
    if (isPartner) {
      const looksTruncated = (s: string | null | undefined) => {
        if (!s) return true;
        const t = String(s).trim();
        return t.length <= 2 || /^[A-Za-zÀ-ÿ]\.?$/.test(t) || /^[A-Za-zÀ-ÿ]+\.$/.test(t);
      };
      const givenName: string = (payload.given_name || payload.name?.split(' ')[0] || '').trim();
      const familyName: string = (payload.family_name || payload.name?.split(' ').slice(1).join(' ') || '').trim();
      if (givenName && looksTruncated(collab.prenom)) updates.prenom = givenName;
      if (familyName && looksTruncated(collab.nom)) updates.nom = familyName;
    }
    // Tracer la dernière connexion : utile côté admin (onglet Collaborateurs)
    // pour voir qui utilise l'app et qui ne s'est jamais connecté.
    updates.last_login_at = new Date();
    if (Object.keys(updates).length) {
      await this.database.db
        .updateTable('collaborateurs')
        .set(updates)
        .where('id', '=', collab.id)
        .execute();
      if (updates.prenom) collab.prenom = updates.prenom;
      if (updates.nom) collab.nom = updates.nom;
    }

    // Issue our own JWT
    const appToken = jwt.sign(
      {
        sub: collab.id,
        email: payload.email.toLowerCase(),
        name: `${collab.prenom} ${collab.nom}`,
        picture: payload.picture || collab.photo_url,
        isAdmin,
        isSuperAdmin,
        isPartner,
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY },
    );

    return {
      token: appToken,
      user: {
        email: payload.email,
        name: `${collab.prenom} ${collab.nom}`,
        picture: payload.picture || collab.photo_url,
        collabId: collab.id,
        isAdmin,
        isSuperAdmin,
        isPartner,
      },
    };
  }

  /** Verify our app JWT from Authorization header */
  verifyToken(token: string) {
    try {
      return jwt.verify(token, JWT_SECRET) as any;
    } catch (e) {
      throw new UnauthorizedException('Token invalide ou expiré');
    }
  }
}
