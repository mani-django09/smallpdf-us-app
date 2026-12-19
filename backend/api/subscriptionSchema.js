// Included in the same SQLite migration as the API credit ledger.
module.exports = `
  CREATE TABLE IF NOT EXISTS api_offers (
    id INTEGER PRIMARY KEY, tier TEXT NOT NULL, period TEXT NOT NULL, amount INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR', credits INTEGER NOT NULL, provider TEXT, enabled INTEGER NOT NULL DEFAULT 0,
    actor TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS api_offer_versions ON api_offers(tier,period,id);
  DROP VIEW IF EXISTS api_current_offers;
  CREATE VIEW api_current_offers AS
    SELECT * FROM api_offers WHERE id IN (SELECT MAX(id) FROM api_offers GROUP BY currency,tier,period);
  INSERT OR IGNORE INTO api_offers(id,tier,period,amount,credits,actor,reason,created_at) VALUES
    (1,'starter','monthly',29900,2000,'system','Preview',0),
    (2,'starter','yearly',299000,24000,'system','Preview',0),
    (3,'business','monthly',99900,8500,'system','Preview',0),
    (4,'business','yearly',999000,102000,'system','Preview',0),
    (5,'enterprise','monthly',399900,40000,'system','Preview',0),
    (6,'enterprise','yearly',3999000,480000,'system','Preview',0);
  INSERT OR IGNORE INTO api_offers(id,tier,period,currency,amount,credits,actor,reason,created_at) VALUES
    (-1,'starter','monthly','USD',400,2000,'system','Preview',0),
    (-2,'starter','yearly','USD',4000,24000,'system','Preview',0),
    (-3,'business','monthly','USD',1200,8500,'system','Preview',0),
    (-4,'business','yearly','USD',12000,102000,'system','Preview',0),
    (-5,'enterprise','monthly','USD',4900,40000,'system','Preview',0),
    (-6,'enterprise','yearly','USD',49000,480000,'system','Preview',0);
  CREATE TABLE IF NOT EXISTS api_dodo_sessions (
    intent TEXT PRIMARY KEY, remote_id TEXT UNIQUE, session_id TEXT UNIQUE, checkout_url TEXT
  );
  CREATE TABLE IF NOT EXISTS api_subscriptions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, offer_id INTEGER NOT NULL,
    pending_offer INTEGER, status TEXT NOT NULL, ending INTEGER NOT NULL DEFAULT 0,
    period_end INTEGER, created_at INTEGER NOT NULL, synced_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS api_subscription_owner ON api_subscriptions(user_id)
    WHERE status NOT IN ('cancelled','expired','completed');
  CREATE TABLE IF NOT EXISTS api_sub_terms (
    subscription_id TEXT NOT NULL, offer_id INTEGER NOT NULL, PRIMARY KEY(subscription_id,offer_id)
  );
  CREATE TRIGGER IF NOT EXISTS api_initial_terms AFTER INSERT ON api_subscriptions BEGIN
    INSERT INTO api_sub_terms VALUES(NEW.id,NEW.offer_id);
  END;
  CREATE TRIGGER IF NOT EXISTS api_pending_terms AFTER UPDATE OF pending_offer ON api_subscriptions
  WHEN NEW.pending_offer IS NOT NULL BEGIN
    INSERT OR IGNORE INTO api_sub_terms VALUES(NEW.id,NEW.pending_offer);
  END;
  CREATE TABLE IF NOT EXISTS api_sub_charges (
    payment_id TEXT PRIMARY KEY, subscription_id TEXT NOT NULL, offer_id INTEGER NOT NULL,
    order_id TEXT NOT NULL UNIQUE, cycle INTEGER NOT NULL, UNIQUE(subscription_id,cycle)
  );
  CREATE TABLE IF NOT EXISTS api_billing_prefs (
    user_id INTEGER PRIMARY KEY, threshold INTEGER NOT NULL DEFAULT 100, notify INTEGER NOT NULL DEFAULT 0,
    reserve INTEGER NOT NULL DEFAULT 0, step INTEGER NOT NULL DEFAULT 0, alerted INTEGER NOT NULL DEFAULT 0,
    retry_at INTEGER DEFAULT 0, last_release INTEGER, released INTEGER DEFAULT 0
  );
  CREATE TRIGGER IF NOT EXISTS api_auto_release AFTER UPDATE OF balance ON api_wallets
  WHEN NEW.balance < OLD.balance BEGIN
    UPDATE api_billing_prefs SET
      last_release=CAST(strftime('%s','now') AS INTEGER)*1000,
      released=MIN(reserve,MAX(step,threshold+1-(NEW.balance-reserve))),
      reserve=reserve-MIN(reserve,MAX(step,threshold+1-(NEW.balance-reserve)))
    WHERE user_id=NEW.user_id AND reserve>0 AND NEW.balance-reserve<=threshold;
  END;
  CREATE TRIGGER IF NOT EXISTS api_alert_reset AFTER UPDATE OF balance ON api_wallets
  WHEN NEW.balance > OLD.balance BEGIN
    UPDATE api_billing_prefs SET alerted=0 WHERE user_id=NEW.user_id AND NEW.balance>threshold;
  END;
`
