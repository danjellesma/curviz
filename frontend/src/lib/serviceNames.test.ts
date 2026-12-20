import { describe, expect, it } from "vitest";

import {
  SERVICE_LONG_NAMES,
  serviceLongName,
  serviceShortName,
} from "./serviceNames";

const CSV_CODES = [
  "ACM",
  "APNFee",
  "AWSAmplify",
  "AWSBackup",
  "AWSCloudFormation",
  "AWSCloudShell",
  "AWSCloudTrail",
  "AWSConfig",
  "AWSCostExplorer",
  "AWSDataTransfer",
  "AWSDirectoryService",
  "AWSELB",
  "AWSEvents",
  "AWSGlue",
  "AWSLambda",
  "AWSQueueService",
  "AWSSecretsManager",
  "AWSSecurityHub",
  "AWSServiceCatalog",
  "AWSSupportBusiness",
  "AWSSystemsManager",
  "AWSXRay",
  "AmazonApiGateway",
  "AmazonCloudFront",
  "AmazonCloudWatch",
  "AmazonDynamoDB",
  "AmazonEC2",
  "AmazonECR",
  "AmazonECRPublic",
  "AmazonECS",
  "AmazonEFS",
  "AmazonES",
  "AmazonElastiCache",
  "AmazonGlacier",
  "AmazonGuardDuty",
  "AmazonKinesis",
  "AmazonKinesisFirehose",
  "AmazonLocationService",
  "AmazonRDS",
  "AmazonRegistrar",
  "AmazonRoute53",
  "AmazonS3",
  "AmazonSES",
  "AmazonSNS",
  "AmazonStates",
  "AmazonTimestream",
  "AmazonVPC",
  "AmazonWorkDocs",
  "AmazonWorkSpaces",
  "ComputeSavingsPlans",
  "PaymentCryptography",
  "awskms",
  "awswaf",
];

describe("SERVICE_LONG_NAMES", () => {
  it("covers all 53 CSV product codes with non-empty long names", () => {
    expect(Object.keys(SERVICE_LONG_NAMES)).toHaveLength(53);
    expect(CSV_CODES).toHaveLength(53);
    for (const code of CSV_CODES) {
      expect(SERVICE_LONG_NAMES[code], code).toBeTruthy();
    }
    expect(SERVICE_LONG_NAMES.AmazonEC2).toBe("Amazon Elastic Compute Cloud");
    expect(SERVICE_LONG_NAMES.AWSEvents).toBe("CloudWatch Events");
  });
});

describe("serviceLongName", () => {
  it("returns the reference name for known codes and undefined otherwise", () => {
    expect(serviceLongName("AmazonS3")).toBe("Amazon Simple Storage Service");
    expect(serviceLongName("awskms")).toBe("AWS Key Management Service");
    expect(serviceLongName("NoSuchService")).toBeUndefined();
    expect(serviceLongName("")).toBeUndefined();
    expect(serviceLongName(null as unknown as string)).toBeUndefined();
  });
});

describe("serviceShortName", () => {
  it("maps every CSV code to a non-empty, unique short name", () => {
    const shorts = CSV_CODES.map((code) => serviceShortName(code));
    for (const short of shorts) {
      expect(short.length).toBeGreaterThan(0);
    }
    expect(new Set(shorts).size).toBe(CSV_CODES.length);
  });

  it("uses the explicit short names", () => {
    const expected: Record<string, string> = {
      AmazonEC2: "EC2",
      AmazonCloudFront: "CloudFront",
      AmazonRDS: "RDS",
      AmazonVPC: "VPC",
      AmazonS3: "S3",
      AWSMarketplace: "Marketplace",
      AWSFargate: "Fargate",
      AmazonDynamoDB: "DynamoDB",
      AmazonElastiCache: "ElastiCache",
      AmazonEKS: "EKS",
      AWSLambda: "Lambda",
      AmazonCloudWatch: "CloudWatch",
      awskms: "KMS",
      AWSELB: "ELB",
      AmazonApiGateway: "API Gateway",
      AWSDataTransfer: "Data Transfer",
      AmazonS3GlacierDeepArchive: "S3 Glacier Deep Archive",
      AmazonES: "OpenSearch",
      AWSQueueService: "SQS",
      AmazonStates: "Step Functions",
      AmazonRoute53: "Route 53",
      AmazonKinesisFirehose: "Kinesis Firehose",
      AmazonLocationService: "Location Service",
      AmazonECRPublic: "ECR Public",
      AWSXRay: "X-Ray",
      AWSSecretsManager: "Secrets Manager",
      AWSSecurityHub: "Security Hub",
      AWSServiceCatalog: "Service Catalog",
      AWSSystemsManager: "Systems Manager",
      AWSCostExplorer: "Cost Explorer",
      AWSDirectoryService: "Directory Service",
      AWSEvents: "Events",
      APNFee: "APN Fee",
      AWSSupportBusiness: "Support (Business)",
      ComputeSavingsPlans: "Compute Savings Plans",
      PaymentCryptography: "Payment Cryptography",
      awswaf: "WAF",
    };
    for (const [code, short] of Object.entries(expected)) {
      expect(serviceShortName(code), code).toBe(short);
    }
  });

  it("strips Amazon/AWS for unlisted codes with a real suffix", () => {
    expect(serviceShortName("AWSMarketplace")).toBe("Marketplace");
    expect(serviceShortName("AWSFargate")).toBe("Fargate");
    expect(serviceShortName("AmazonEKS")).toBe("EKS");
    expect(serviceShortName("AWS2Thing")).toBe("2Thing");
  });

  it("leaves Other, empty and null-like input alone", () => {
    expect(serviceShortName("Other")).toBe("Other");
    expect(serviceShortName("")).toBe("");
    expect(serviceShortName(null as unknown as string)).toBeNull();
    expect(serviceShortName(undefined as unknown as string)).toBeUndefined();
  });

  it("keeps bare Amazon/AWS and unknown-looking codes unchanged", () => {
    expect(serviceShortName("Amazon")).toBe("Amazon");
    expect(serviceShortName("AWS")).toBe("AWS");
    expect(serviceShortName("awslower")).toBe("awslower");
    expect(serviceShortName("MysteryCode")).toBe("MysteryCode");
    expect(serviceShortName("amazon")).toBe("amazon");
  });
});
