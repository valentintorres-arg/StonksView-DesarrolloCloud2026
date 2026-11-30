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
  // Bancos y billeteras virtuales (plazos fijos, FCI y saldos)
  { name: "Mercado Pago", type: "bank" },
  { name: "Banco Galicia", type: "bank" },
  { name: "Banco Santander", type: "bank" },
  { name: "BBVA", type: "bank" },
  { name: "Banco Nación", type: "bank" },
  { name: "Banco Macro", type: "bank" },
  { name: "Banco Provincia", type: "bank" },
  { name: "Brubank", type: "bank" },
  { name: "Ualá", type: "bank" },
  { name: "Naranja X", type: "bank" },
];
