-- Esquema de datos de 7metro para Supabase.
-- Generado desde el esquema PostgreSQL local. Idempotente para tablas ya existentes.
-- La tabla public.erabiltzaileak se conserva porque ya contiene las cuentas de login.

BEGIN;
CREATE TABLE IF NOT EXISTS api_sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at DOUBLE PRECISION NOT NULL);

-- public.erabiltzaileak ya existe y se conserva; contiene los usuarios de login.
CREATE TABLE IF NOT EXISTS kategoriak (
            id_kategoria SERIAL PRIMARY KEY,
            izena TEXT NOT NULL
        );

CREATE TABLE IF NOT EXISTS makrozikloak (
            id_makro SERIAL PRIMARY KEY,
            izena TEXT NOT NULL,
            hasiera_data TEXT,
            amaiera_data TEXT
        , id_erabiltzailea INTEGER NOT NULL DEFAULT 1, id_plangintza INTEGER NULL);

CREATE TABLE IF NOT EXISTS mikro_motak (id_mota SERIAL PRIMARY KEY, izena TEXT NOT NULL UNIQUE);

CREATE TABLE IF NOT EXISTS partida_plangintzak (
                    id_partida INTEGER NOT NULL,
                    id_plangintza INTEGER NOT NULL,
                    PRIMARY KEY (id_partida, id_plangintza)
                );

CREATE TABLE IF NOT EXISTS partidak (
            id_partida SERIAL PRIMARY KEY,
            data_ordua TEXT NOT NULL,
            aurkaria TEXT NOT NULL,
            lekua TEXT DEFAULT 'Etxean',
            emaitza_geurea INTEGER DEFAULT 0,
            emaitza_aurkaria INTEGER DEFAULT 0,
            xehetasun_maila INTEGER DEFAULT 1,
            partida_analisia TEXT,
            bideo_url TEXT,
            estatistika_aurreratuak TEXT
        , id_erabiltzailea INTEGER NOT NULL DEFAULT 1, id_plangintza INTEGER NULL);

CREATE TABLE IF NOT EXISTS saio_plangintzak (
                    id_saio INTEGER NOT NULL,
                    id_plangintza INTEGER NOT NULL,
                    PRIMARY KEY (id_saio, id_plangintza)
                );

CREATE TABLE IF NOT EXISTS tarteak (id_tartea SERIAL PRIMARY KEY, izena TEXT NOT NULL UNIQUE);

CREATE TABLE IF NOT EXISTS ariketak (
            id_ariketa SERIAL PRIMARY KEY,
            izena TEXT NOT NULL,
            deskribapena TEXT,
            jokalari_kopurua INTEGER,
            kategoria TEXT,
            espezifizitatea INTEGER,
            arbela_datuak TEXT,
            bideo_url TEXT,
            id_kategoria INTEGER,
            id_erabiltzailea INTEGER,
            sortze_data TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
        );

CREATE TABLE IF NOT EXISTS jokalariak (
            id_jokalaria SERIAL PRIMARY KEY,
            dortsala INTEGER,
            izena TEXT,
            abizena TEXT,
            posizioa TEXT,
            egoera TEXT DEFAULT 'Erabilgarri',
            jaiotze_data TEXT,
            altuera_cm INTEGER,
            pisua_kg INTEGER,
            eskua TEXT,
            telefonoa TEXT,
            emaila TEXT,
            oharrak TEXT,
            id_erabiltzailea INTEGER,
            FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
        );

CREATE TABLE IF NOT EXISTS mikrozikloak (
            id_mikroziklo SERIAL PRIMARY KEY,
            id_makro INTEGER,
            aste_zenbakia INTEGER,
            hasiera_data TEXT NOT NULL,
            amaiera_data TEXT NOT NULL,
            mota TEXT NOT NULL DEFAULT 'Karga',
            helburu_nagusia TEXT,
            oharrak TEXT, id_erabiltzailea INTEGER NOT NULL DEFAULT 1,
            FOREIGN KEY (id_makro) REFERENCES makrozikloak(id_makro) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS progresioak (
            id_progresio SERIAL PRIMARY KEY,
            izena TEXT NOT NULL UNIQUE,
            id_erabiltzailea INTEGER,
            FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
        );

CREATE TABLE IF NOT EXISTS taldeak (
                    id_taldea SERIAL PRIMARY KEY,
                    izena TEXT NOT NULL,
                    id_erabiltzailea INTEGER NOT NULL,
                    FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
                );

CREATE TABLE IF NOT EXISTS txapelketak (
            id_txapelketa SERIAL PRIMARY KEY,
            izena TEXT NOT NULL,
            data_ordua TEXT NOT NULL,
            lekua TEXT,
            kategoria TEXT,
            id_erabiltzailea INTEGER, id_plangintza INTEGER NULL,
            FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
        );

CREATE TABLE IF NOT EXISTS kategoriak_has_ariketak (
            kategoriak_id_kategoria INTEGER NOT NULL,
            ariketak_id_ariketa INTEGER NOT NULL,
            PRIMARY KEY (kategoriak_id_kategoria, ariketak_id_ariketa),
            FOREIGN KEY (kategoriak_id_kategoria) REFERENCES kategoriak(id_kategoria) ON DELETE CASCADE,
            FOREIGN KEY (ariketak_id_ariketa) REFERENCES ariketak(id_ariketa) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS partida_jokalariak (
            id_partida INTEGER NOT NULL,
            id_jokalaria INTEGER NOT NULL,
            golak INTEGER DEFAULT 0,
            jaurtiketak INTEGER DEFAULT 0,
            PRIMARY KEY (id_partida, id_jokalaria),
            FOREIGN KEY (id_partida) REFERENCES partidak(id_partida) ON DELETE CASCADE,
            FOREIGN KEY (id_jokalaria) REFERENCES jokalariak(id_jokalaria) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS partidu_jaurtiketak (
            id_jaurtiketa SERIAL PRIMARY KEY,
            id_partida INTEGER,
            id_jokalaria INTEGER,
            minutua INTEGER,
            mota TEXT NOT NULL,
            taldea TEXT,
            jatorri_x DOUBLE PRECISION,
            jatorri_y DOUBLE PRECISION,
            helburu_x DOUBLE PRECISION,
            helburu_y DOUBLE PRECISION,
            FOREIGN KEY (id_partida) REFERENCES partidak(id_partida) ON DELETE CASCADE,
            FOREIGN KEY (id_jokalaria) REFERENCES jokalariak(id_jokalaria) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS partidu_zigorrak (
            id_zigorra SERIAL PRIMARY KEY,
            id_partida INTEGER,
            id_jokalaria INTEGER,
            mota TEXT NOT NULL,
            minutua INTEGER DEFAULT 0,
            FOREIGN KEY (id_partida) REFERENCES partidak(id_partida) ON DELETE CASCADE,
            FOREIGN KEY (id_jokalaria) REFERENCES jokalariak(id_jokalaria) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS plangintzak (
                    id_plangintza SERIAL PRIMARY KEY,
                    izena TEXT NOT NULL,
                    id_taldea INTEGER NOT NULL,
                    id_erabiltzailea INTEGER NOT NULL,
                    FOREIGN KEY (id_taldea) REFERENCES taldeak(id_taldea),
                    FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
                );

CREATE TABLE IF NOT EXISTS progresioak_has_ariketak (
            progresioak_id_progresio INTEGER NOT NULL,
            ariketak_id_ariketa INTEGER NOT NULL,
            ordena INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (progresioak_id_progresio, ariketak_id_ariketa),
            FOREIGN KEY (progresioak_id_progresio) REFERENCES progresioak(id_progresio) ON DELETE CASCADE,
            FOREIGN KEY (ariketak_id_ariketa) REFERENCES ariketak(id_ariketa) ON DELETE CASCADE
        );

CREATE TABLE IF NOT EXISTS saioak (
            id_saio SERIAL PRIMARY KEY,
            id_mikroziklo INTEGER,
            data_ordua TEXT NOT NULL,
            lekua TEXT DEFAULT 'Kiroldegia',
            rpe_aurreikusia INTEGER,
            helburu_taktikoa TEXT,
            id_erabiltzailea INTEGER, id_plangintza INTEGER NULL,
            FOREIGN KEY (id_mikroziklo) REFERENCES mikrozikloak(id_mikroziklo) ON DELETE SET NULL,
            FOREIGN KEY (id_erabiltzailea) REFERENCES erabiltzaileak(id_erabiltzailea)
        );

CREATE TABLE IF NOT EXISTS saio_bertaratzea (
            id_bertaratzea SERIAL PRIMARY KEY,
            id_saio INTEGER NOT NULL,
            id_jokalaria INTEGER NOT NULL,
            bertaratu INTEGER DEFAULT 1,
            atzerapena_min INTEGER,
            atzerapena_mota TEXT,
            FOREIGN KEY (id_saio) REFERENCES saioak(id_saio) ON DELETE CASCADE,
            FOREIGN KEY (id_jokalaria) REFERENCES jokalariak(id_jokalaria) ON DELETE CASCADE,
            UNIQUE (id_saio, id_jokalaria)
        );

CREATE TABLE IF NOT EXISTS saio_xehetasuna (
            id_xehetasuna SERIAL PRIMARY KEY,
            id_saio INTEGER,
            id_ariketa INTEGER,
            ordena INTEGER,
            iraupena_minutuak INTEGER,
            aldaerak TEXT,
            taldea TEXT, paraleloa INTEGER DEFAULT 0,
            FOREIGN KEY (id_saio) REFERENCES saioak(id_saio) ON DELETE CASCADE,
            FOREIGN KEY (id_ariketa) REFERENCES ariketak(id_ariketa) ON DELETE CASCADE
        );

CREATE INDEX IF NOT EXISTS idx_api_sessions_expiry ON api_sessions(expires_at);

COMMIT;
