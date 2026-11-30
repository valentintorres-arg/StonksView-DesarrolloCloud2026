// Sedes conocidas para sugerir en el alta de tenencias, además de las que ya
// usó el usuario. Es un catálogo fijo y público: las sedes que carga cada
// usuario no se comparten con otros, porque revelarían dónde tiene su plata.

import type { KnownSource } from "./holding-form";

export const SOURCE_CATALOG: KnownSource[] = [
  // Exchanges cripto
  { name: "Binance", type: "exchange" },
  { name: "Coinbase", type: "exchange" },
  { name: "Kraken", type: "exchange" },
  { name: "Bybit", type: "exchange" },
  { name: "OKX", type: "exchange" },
  { name: "Lemon", type: "exchange" },
  { name: "Belo", type: "exchange" },
  { name: "Ripio", type: "exchange" },
  { name: "Buenbit", type: "exchange" },
  // Wallets propias
  { name: "Ledger", type: "wallet" },
  { name: "Trezor", type: "wallet" },
  { name: "MetaMask", type: "wallet" },
  { name: "Trust Wallet", type: "wallet" },
  { name: "Phantom", type: "wallet" },
  // Brokers
  { name: "Interactive Brokers", type: "broker" },
  { name: "InvertirOnline (IOL)", type: "broker" },
  { name: "Bull Market", type: "broker" },
  { name: "Balanz", type: "broker" },
  { name: "Cocos Capital", type: "broker" },
  { name: "PPI", type: "broker" },
  { name: "Schwab", type: "broker" },
  // Bancos y billeteras virtuales (tipo "Otra": no hay un tipo banco)
  { name: "Mercado Pago", type: "other" },
  { name: "Banco Galicia", type: "other" },
  { name: "Banco Santander", type: "other" },
  { name: "BBVA", type: "other" },
  { name: "Banco Nación", type: "other" },
  { name: "Brubank", type: "other" },
  { name: "Ualá", type: "other" },
];
