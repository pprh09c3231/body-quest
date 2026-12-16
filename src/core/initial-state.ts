import balance from '../../data/balance.json';

export const initialBalances = Object.freeze({
  tp: balance.initialTp,
  gold: balance.initialGold,
});

export const goldLimit = balance.goldLimit;
