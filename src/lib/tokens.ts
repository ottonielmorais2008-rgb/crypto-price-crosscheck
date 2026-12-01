export interface Token {
  id: string;
  symbol: string;
  name: string;
  coingeckoId: string;
  coinbaseProduct: string;
  pythId: string;
  bitstampPair?: string;
  krakenPair?: string;
}

export const TOKENS: Token[] = [
  {
    id: "btc",
    symbol: "BTC",
    name: "Bitcoin",
    coingeckoId: "bitcoin",
    coinbaseProduct: "BTC-USD",
    pythId: "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    bitstampPair: "btcusd",
    krakenPair: "XBTUSD",
  },
  {
    id: "eth",
    symbol: "ETH",
    name: "Ethereum",
    coingeckoId: "ethereum",
    coinbaseProduct: "ETH-USD",
    pythId: "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
    bitstampPair: "ethusd",
    krakenPair: "ETHUSD",
  },
  {
    id: "sol",
    symbol: "SOL",
    name: "Solana",
    coingeckoId: "solana",
    coinbaseProduct: "SOL-USD",
    pythId: "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    bitstampPair: "solusd",
    krakenPair: "SOLUSD",
  },
  {
    id: "xrp",
    symbol: "XRP",
    name: "XRP",
    coingeckoId: "ripple",
    coinbaseProduct: "XRP-USD",
    pythId: "0xec5d399846a9209f3fe5881d70aae9268c94339ff9817e8d18ff19fa05eea1c8",
    bitstampPair: "xrpusd",
    krakenPair: "XRPUSD",
  },
  {
    id: "ada",
    symbol: "ADA",
    name: "Cardano",
    coingeckoId: "cardano",
    coinbaseProduct: "ADA-USD",
    pythId: "0x2a01deaec9e51a579277b34b122399984d0bbf57e2458a7e42fecd2829867a0d",
    bitstampPair: "adausd",
    krakenPair: "ADAUSD",
  },
  {
    id: "link",
    symbol: "LINK",
    name: "Chainlink",
    coingeckoId: "chainlink",
    coinbaseProduct: "LINK-USD",
    pythId: "0x8ac0c70fff57e9aefdf5edf44b51d62c2d433653cbb2cf5cc06bb115af04d221",
    bitstampPair: "linkusd",
    krakenPair: "LINKUSD",
  },
  {
    id: "doge",
    symbol: "DOGE",
    name: "Dogecoin",
    coingeckoId: "dogecoin",
    coinbaseProduct: "DOGE-USD",
    pythId: "0xdcef50dd0a4cd2dcc17e45df1676dcb336a11a61c69df7a0299b0150c672d25c",
    bitstampPair: "dogeusd",
    krakenPair: "DOGEUSD",
  },
  {
    id: "ltc",
    symbol: "LTC",
    name: "Litecoin",
    coingeckoId: "litecoin",
    coinbaseProduct: "LTC-USD",
    pythId: "0x6e3f3fa8253588df9326580180233eb791e03b443a3ba7a1d892e73874e19a54",
    bitstampPair: "ltcusd",
    krakenPair: "LTCUSD",
  },
  {
    id: "avax",
    symbol: "AVAX",
    name: "Avalanche",
    coingeckoId: "avalanche-2",
    coinbaseProduct: "AVAX-USD",
    pythId: "0x93da3352f9f1d105fdfe4971cfa80e9dd777bfc5d0f683ebb6e1294b92137bb7",
    bitstampPair: "avaxusd",
    krakenPair: "AVAXUSD",
  },
  {
    id: "sui",
    symbol: "SUI",
    name: "Sui",
    coingeckoId: "sui",
    coinbaseProduct: "SUI-USD",
    pythId: "0x23d7315113f5b1d3ba7a83604c44b94d79f4fd69af77f804fc7f920a6dc65744",
    krakenPair: "SUIUSD",
  },
];

export const DEFAULT_TOKEN_ID = "btc";

export function getToken(id: string): Token | undefined {
  return TOKENS.find((token) => token.id === id);
}
