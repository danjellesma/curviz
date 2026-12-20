/**
 * Friendly AWS service names for display.
 *
 * AWS's product name for each `product_code`, embedded so the bundle never fetches anything
 * at runtime. Raw product codes remain the canonical keys in URLs, filters, API specs, sort
 * keys, color keys and exports; these helpers are only for what the user sees.
 */

/** `product_code` -> AWS product name. */
export const SERVICE_LONG_NAMES: Record<string, string> = {
  ACM: "AWS Certificate Manager",
  APNFee: "APN Annual Program Fee",
  AWSAmplify: "AWS Amplify",
  AWSBackup: "AWS Backup",
  AWSCloudFormation: "AWS CloudFormation",
  AWSCloudShell: "AWS CloudShell",
  AWSCloudTrail: "AWS CloudTrail",
  AWSConfig: "AWS Config",
  AWSCostExplorer: "AWS Cost Explorer",
  AWSDataTransfer: "AWS Data Transfer",
  AWSDirectoryService: "AWS Directory Service",
  AWSELB: "Elastic Load Balancing",
  AWSEvents: "CloudWatch Events",
  AWSGlue: "AWS Glue",
  AWSLambda: "AWS Lambda",
  AWSQueueService: "Amazon Simple Queue Service",
  AWSSecretsManager: "AWS Secrets Manager",
  AWSSecurityHub: "AWS Security Hub",
  AWSServiceCatalog: "AWS Service Catalog",
  AWSSupportBusiness: "AWS Support (Business)",
  AWSSystemsManager: "AWS Systems Manager",
  AWSXRay: "AWS X-Ray",
  AmazonApiGateway: "Amazon API Gateway",
  AmazonCloudFront: "Amazon CloudFront",
  AmazonCloudWatch: "AmazonCloudWatch",
  AmazonDynamoDB: "Amazon DynamoDB",
  AmazonEC2: "Amazon Elastic Compute Cloud",
  AmazonECR: "Amazon EC2 Container Registry (ECR)",
  AmazonECRPublic: "Amazon Elastic Container Registry Public",
  AmazonECS: "Amazon Elastic Container Service",
  AmazonEFS: "Amazon Elastic File System",
  AmazonES: "Amazon OpenSearch Service",
  AmazonElastiCache: "Amazon ElastiCache",
  AmazonGlacier: "Amazon Glacier",
  AmazonGuardDuty: "Amazon GuardDuty",
  AmazonKinesis: "Amazon Kinesis",
  AmazonKinesisFirehose: "Amazon Kinesis Firehose",
  AmazonLocationService: "Amazon Location Service",
  AmazonRDS: "Amazon Relational Database Service",
  AmazonRegistrar: "Amazon Registrar",
  AmazonRoute53: "Amazon Route 53",
  AmazonS3: "Amazon Simple Storage Service",
  AmazonSES: "Amazon Simple Email Service",
  AmazonSNS: "Amazon Simple Notification Service",
  AmazonStates: "AWS Step Functions",
  AmazonTimestream: "Amazon Timestream",
  AmazonVPC: "Amazon Virtual Private Cloud",
  AmazonWorkDocs: "Amazon WorkDocs",
  AmazonWorkSpaces: "Amazon WorkSpaces",
  ComputeSavingsPlans: "Savings Plans for AWS Compute usage",
  PaymentCryptography: "AWS Payment Cryptography",
  awskms: "AWS Key Management Service",
  awswaf: "AWS WAF",
};

/** Explicit short names where stripping a prefix would be wrong or too vague. */
const SHORT_NAME_OVERRIDES: Record<string, string> = {
  ACM: "Certificate Manager",
  APNFee: "APN Fee",
  AWSAmplify: "Amplify",
  AWSBackup: "Backup",
  AWSCloudFormation: "CloudFormation",
  AWSCloudShell: "CloudShell",
  AWSCloudTrail: "CloudTrail",
  AWSConfig: "Config",
  AWSCostExplorer: "Cost Explorer",
  AWSDataTransfer: "Data Transfer",
  AWSDirectoryService: "Directory Service",
  AWSELB: "ELB",
  AWSEvents: "Events",
  AWSGlue: "Glue",
  AWSLambda: "Lambda",
  AWSQueueService: "SQS",
  AWSSecretsManager: "Secrets Manager",
  AWSSecurityHub: "Security Hub",
  AWSServiceCatalog: "Service Catalog",
  AWSSupportBusiness: "Support (Business)",
  AWSSystemsManager: "Systems Manager",
  AWSXRay: "X-Ray",
  AmazonApiGateway: "API Gateway",
  AmazonCloudFront: "CloudFront",
  AmazonCloudWatch: "CloudWatch",
  AmazonDynamoDB: "DynamoDB",
  AmazonEC2: "EC2",
  AmazonECR: "ECR",
  AmazonECRPublic: "ECR Public",
  AmazonECS: "ECS",
  AmazonEFS: "EFS",
  AmazonES: "OpenSearch",
  AmazonElastiCache: "ElastiCache",
  AmazonGlacier: "Glacier",
  AmazonGuardDuty: "GuardDuty",
  AmazonKinesis: "Kinesis",
  AmazonKinesisFirehose: "Kinesis Firehose",
  AmazonLocationService: "Location Service",
  AmazonRDS: "RDS",
  AmazonRegistrar: "Registrar",
  AmazonRoute53: "Route 53",
  AmazonS3: "S3",
  AmazonS3GlacierDeepArchive: "S3 Glacier Deep Archive",
  AmazonSES: "SES",
  AmazonSNS: "SNS",
  AmazonStates: "Step Functions",
  AmazonTimestream: "Timestream",
  AmazonVPC: "VPC",
  AmazonWorkDocs: "WorkDocs",
  AmazonWorkSpaces: "WorkSpaces",
  ComputeSavingsPlans: "Compute Savings Plans",
  PaymentCryptography: "Payment Cryptography",
  awskms: "KMS",
  awswaf: "WAF",
};

/** The reference long name for a product code, or `undefined` when unknown. */
export function serviceLongName(code: string): string | undefined {
  if (!code) return undefined;
  return SERVICE_LONG_NAMES[code];
}

/**
 * A friendly short display name for a product code.
 *
 * Explicit overrides win; otherwise a leading `Amazon` or `AWS` is stripped when the
 * remainder looks like a real name (starts uppercase or a digit). Anything else —
 * empty/falsy input, no prefix, a bare `Amazon`/`AWS`, or a lowercase remainder — is
 * returned unchanged. Never returns an empty string.
 */
export function serviceShortName(code: string): string {
  if (!code) return code;
  const override = SHORT_NAME_OVERRIDES[code];
  if (override) return override;
  const match = /^(?:amazon|aws)(.+)$/i.exec(code);
  if (match && /^[A-Z0-9]/.test(match[1])) return match[1];
  return code;
}
