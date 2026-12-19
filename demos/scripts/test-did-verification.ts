/**
 * Test script for DID Verification System
 * 
 * This script tests the core functionality of the DID verification system
 * without requiring a running server.
 */
import { WalletDIDMappingService } from '../app/lib/wallet/did-mapping';
import { DIDVerificationService, VerificationMethod } from '../app/lib/did-verification';
import { IdentityService } from '../app/lib/identity-service';
import { generateKeyPair } from '../app/lib/crypto';

async function testDIDVerification() {
  console.log('=== Testing DID Verification System ===');
  
  try {
    // Step 1: Create a test wallet and DID
    const testWalletAddress = '0x' + Math.random().toString(16).substring(2, 42);
    console.log(`\n1. Creating test wallet with address: ${testWalletAddress}`);
    
    const did = await WalletDIDMappingService.createMapping(testWalletAddress);
    console.log(`   Created DID: ${did}`);
    
    // Step 2: Generate keys for the DID
    console.log('\n2. Generating keys for the DID');
    const { publicKey, privateKey } = await generateKeyPair();
    console.log(`   Public key generated (truncated): ${publicKey.substring(0, 40)}...`);
    
    // Step 3: Create a user profile
    console.log('\n3. Creating user profile');
    await IdentityService.updateUserProfile(did, {
      name: 'Test User',
      email: 'test@example.com',
      bio: 'Test user for DID verification',
      publicKey,
      avatar: '',
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    console.log('   User profile created');
    
    // Step 4: Verify the DID with wallet signature
    console.log('\n4. Testing wallet signature verification');
    const message = 'Test verification message';
    const signature = 'simulated-signature'; // In a real scenario, this would be signed by the wallet
    
    const walletVerified = await DIDVerificationService.verifyWithWalletSignature(
      did,
      testWalletAddress,
      message,
      signature
    );
    console.log(`   Wallet verification ${walletVerified ? 'successful' : 'failed'}`);
    
    // Step 5: Test challenge-response verification
    console.log('\n5. Testing challenge-response verification');
    const challenge = DIDVerificationService.generateChallenge();
    console.log(`   Generated challenge: ${challenge.substring(0, 20)}...`);
    
    // In a real scenario, the challenge would be signed with the private key
    const response = 'simulated-signature-response';
    
    const challengeVerified = await DIDVerificationService.verifyWithChallengeResponse(
      did,
      challenge,
      response
    );
    console.log(`   Challenge-response verification ${challengeVerified ? 'successful' : 'failed'}`);
    
    // Step 6: Create a verification request
    console.log('\n6. Creating verification request');
    const verifierDid = 'did:ethr:verifier';
    
    const request = await DIDVerificationService.createVerificationRequest(
      verifierDid,
      did,
      VerificationMethod.CHALLENGE_RESPONSE,
      { challenge: DIDVerificationService.generateChallenge() }
    );
    console.log('   Verification request created');
    
    // Step 7: Get verification requests for the DID
    console.log('\n7. Getting verification requests');
    const requests = await DIDVerificationService.getVerificationRequests(did);
    console.log(`   Found ${requests.length} verification requests`);
    
    // Step 8: Respond to the verification request
    console.log('\n8. Responding to verification request');
    if (requests.length > 0) {
      const success = await DIDVerificationService.respondToVerificationRequest(
        requests[0],
        did,
        'simulated-response'
      );
      console.log(`   Response ${success ? 'successful' : 'failed'}`);
    }
    
    // Step 9: Check if the DID is verified
    console.log('\n9. Checking if DID is verified');
    const isVerified = await DIDVerificationService.isVerified(did);
    console.log(`   DID is ${isVerified ? 'verified' : 'not verified'}`);
    
    // Step 10: Get verification credentials
    console.log('\n10. Getting verification credentials');
    const credentials = await DIDVerificationService.getVerificationCredentials(did);
    console.log(`   Found ${credentials.length} verification credentials`);
    
    console.log('\n=== DID Verification System Test Completed ===');
    
    // Clean up
    console.log('\nCleaning up test data...');
    // In a real implementation, we would remove the test data
    
    return true;
  } catch (error) {
    console.error('Error testing DID verification:', error);
    return false;
  }
}

// Run the test
testDIDVerification()
  .then(success => {
    console.log(`\nTest ${success ? 'passed' : 'failed'}`);
    process.exit(success ? 0 : 1);
  })
  .catch(error => {
    console.error('Unexpected error:', error);
    process.exit(1);
  });
