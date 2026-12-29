# IPNET CYBER BATTLE — CTF Platform

Plateforme Capture The Flag (CTF) complète construite à partir de l'identité visuelle téléchargée depuis Lovable (`downloaded_site/`) et finalisée selon l'ensemble du cahier des charges **IPNET CYBER BATTLE PLATFORM**.

## Architecture

- **Frontend** : React 18, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide React, React Markdown (`remark-gfm` + `rehype-sanitize`), Sonner, Zod.
- **Backend** : Supabase (PostgreSQL + Auth + Storage privé + Edge Functions + Realtime).
- **Archive d'origine** : les fichiers compilés téléchargés depuis `https://pixel-perfect-picture-2448.lovable.app/` sont conservés intacts dans [`downloaded_site/`](./downloaded_site/).

## Ce qui a été complété

- **Pages publiques & joueurs** :
  - `/` Landing page fidèle au design original (`cyber-skull.png`, palette sombre + cyan électrique + violet), connectée aux stats temps réel, catégories configurables, challenges vedettes et Top opérateurs.
  - `/challenges` Catalogue complet (recherche, filtres catégorie / difficulté / statut résolu, tri par points ou titre, pagination).
  - `/challenge/:id` Détails complets avec rendu **Markdown sécurisé**, infos de connexion, téléchargement de fichiers par **URL signées temporaires**, indices dépliables et soumission de flag (`IPNET{...}`).
  - `/leaderboard` Podium Top 3, recherche par pseudo, mise à jour **temps réel** (Supabase Realtime), mise en avant du classement du joueur connecté.
  - `/login`, `/register`, `/forgot-password`, `/reset-password`, `/profile` (avec upload d'avatar, bio, historique des résolutions et rang).
  - `/about` Règles et présentation de la compétition.
- **Dashboard Administrateur (`/admin`, protégé par rôle `admin`)** :
  - Statistiques (joueurs, challenges publiés/brouillons/archivés, solves, soumissions, plus résolus, plus difficiles).
  - CRUD complet des challenges (création, édition, publication, dépublication, archivage, suppression avec confirmation, aperçu Markdown en direct).
  - Configuration sécurisée du flag attendu (stocké **haché en SHA-256 salé** via RPC `admin_set_challenge_flag`, jamais relu en clair côté frontend).
  - Upload multiple, remplacement et suppression des fichiers joints (bucket privé `challenge-files`, max 50 Mo, contrôle des extensions CTF).
  - Gestion des indices (`challenge_hints`), catégories (prêt pour vos 4 catégories), auteurs et compétitions (`IPNET Cyber Battle 1` déjà pré-configurée **sans inventer les 23 challenges**).
  - Gestion des joueurs (scores, solves, rôle `player`/`admin`) et journal des soumissions.
- **Base de données & Sécurité (`supabase/`)** :
  - [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql) : 12 tables normalisées (`profiles`, `user_roles`, `competitions`, `categories`, `challenge_authors`, `challenges`, `challenge_flags`, `challenge_files`, `challenge_hints`, `submissions`, `solves`, `score_history`), clés étrangères, index, contraintes, RLS strict sur chaque table, buckets Storage et policies.
  - Validation atomique anti-race condition (`pg_advisory_xact_lock`), anti-doublon (`UNIQUE(user_id, challenge_id)`), rate limiting (10 tentatives/min par challenge, 30/min global).
  - Edge Functions : [`supabase/functions/submit-flag/index.ts`](./supabase/functions/submit-flag/index.ts) et [`supabase/functions/download-challenge-file/index.ts`](./supabase/functions/download-challenge-file/index.ts).

## Installation & Démarrage

### 1. Installer Node.js et les dépendances
```bash
# Node.js >= 20 requis
npm install
```

### 2. Configurer Supabase
1. Créez un projet sur [Supabase](https://supabase.com) (ou utilisez votre projet Supabase existant).
   - *Info récupérée dans le bundle Lovable téléchargé* :
     - Project ID : `egkqujoqviyjaclizyuk`
     - URL : `https://c--d6687c0e-e391-4cf6-9a19-e498b1a98ffe-prod.lovable.cloud`
     - Clé publique (publishable) : `sb_publishable_o9L3Z59XwKezdPgrdidotg_MQ8aIm2H`
   - Pour repartir sur votre propre instance Supabase, créez simplement un nouveau projet et utilisez ses clés publiques. **Ne placez jamais une `service_role` key dans le frontend.**
2. Copiez `.env.example` vers `.env` et renseignez :
   ```env
   VITE_SUPABASE_URL=https://VOTRE_PROJET.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=VOTRE_CLE_PUBLIQUE
   VITE_SUPABASE_PROJECT_ID=VOTRE_PROJECT_ID
   ```
3. Exécutez [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql) dans le **SQL Editor** de Supabase (ou via `supabase db push`).
4. Déployez les Edge Functions (optionnel mais recommandé — le frontend dispose aussi d'un fallback vers les RPC SQL sécurisées protégées par RLS) :
   ```bash
   supabase functions deploy submit-flag
   supabase functions deploy download-challenge-file
   ```

### 3. Promouvoir le premier administrateur
Après vous être inscrit sur la plateforme via `/register`, exécutez dans le SQL Editor Supabase :
```sql
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE email = 'votre-email@exemple.com'
ON CONFLICT (user_id, role) DO NOTHING;
```

### 4. Lancer en développement / build production
```bash
npm run dev
npm run typecheck
npm run build
```
