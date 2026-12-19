/**
 * Deployment Script
 * 
 * NOTE: This script intentionally uses ethers.js instead of viem because:
 * 1. Hardhat's native TypeScript support is optimized for ethers.js
 * 2. This is a development-only script not used in production
 * 3. Hardhat's TypeChain integration generates ethers.js-compatible types
 * 
 * While the rest of the application has migrated to viem, development scripts
 * that interact with Hardhat may continue to use ethers.js for simplicity.
 */

import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  
  console.log("Deploying contracts with the account:", deployer.address);
  console.log("Account balance:", (await deployer.getBalance()).toString());

  // Deploy the proposal contract
  const ProposalContract = await ethers.getContractFactory("ProposalContract");
  const proposalContract = await ProposalContract.deploy();
  
  await proposalContract.deployed();
  
  console.log("ProposalContract deployed to:", proposalContract.address);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
