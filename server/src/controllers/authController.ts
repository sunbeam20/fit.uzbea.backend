import { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { PrismaClient } from "../../generated/prisma";
import { generateId } from "../utils/idGenerator";

const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

export const register = async (req: Request, res: Response) => {
  try {
    const { name, email, password, password_confirmation } = req.body;

    // Validation
    if (!name || !email || !password || !password_confirmation) {
      return res.status(400).json({
        message: 'All fields are required'
      });
    }

    if (password !== password_confirmation) {
      return res.status(400).json({
        message: 'Passwords do not match'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        message: 'Password must be at least 6 characters long'
      });
    }

    // Check if user already exists
    const existingUser = await prisma.users.findFirst({
      where: { email }
    });

    if (existingUser) {
      return res.status(400).json({
        message: 'User already exists'
      });
    }

    // Prefer Sales Executive (seeded); fall back to any role containing "Sales"
    const defaultRole =
      (await prisma.roles.findFirst({ where: { name: 'Sales Executive' } })) ||
      (await prisma.roles.findFirst({ where: { name: { contains: 'Sales' } } })) ||
      (await prisma.roles.findFirst());

    if (!defaultRole) {
      return res.status(500).json({
        message: 'Default role not found'
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const user = await prisma.users.create({
      data: {
        userId: await generateId('users', 'USR'),
        name,
        email,
        password: hashedPassword,
        role_id: defaultRole.id,
        status: 'Active',
      },
      include: {
        Roles: true
      }
    });

    // Generate token
    const token = jwt.sign(
      { 
        userId: user.id, 
        email: user.email,
        role: user.Roles?.name 
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Return user data (without password)
    const { password: _, ...userWithoutPassword } = user;
    res.json({
      user: {
        ...userWithoutPassword,
        role: user.Roles?.name
      },
      token,
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: 'Email and password are required'
      });
    }

    // Find user
    const user = await prisma.users.findFirst({
      where: { 
        email,
        status: 'Active'
      },
      include: {
        Roles: true
      }
    });

    if (!user) {
      return res.status(401).json({
        message: 'Invalid credentials'
      });
    }

    const isValidPassword = await bcrypt.compare(password, user.password);

    if (!isValidPassword) {
      return res.status(401).json({
        message: 'Invalid credentials'
      });
    }

    // Generate token
    const token = jwt.sign(
      { 
        userId: user.id, 
        email: user.email,
        role: user.Roles?.name 
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Return user data (without password)
    const { password: _, ...userWithoutPassword } = user;

    res.json({
      user: {
        ...userWithoutPassword,
        role: user.Roles?.name
      },
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      message: 'Internal server error'
    });
  }
};

export const getMe = async (req: Request, res: Response) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({
        message: 'No token provided'
      });
    }

    // Verify token
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    
    // Find user
    const user = await prisma.users.findFirst({
      where: { 
        id: decoded.userId,
        status: 'Active'
      },
      include: {
        Roles: true
      }
    });

    if (!user) {
      return res.status(404).json({
        message: 'User not found'
      });
    }

    // Return user data (without password)
    const { password: _, ...userWithoutPassword } = user;
    res.json({
      ...userWithoutPassword,
      role: user.Roles?.name
    });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(401).json({
      message: 'Invalid token'
    });
  }
};

export const logout = async (req: Request, res: Response) => {
  res.json({ message: 'Logged out successfully' });
};

export interface AuthRequest extends Request {
  user?: any;
}

export const authenticate = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.header("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ 
        success: false,
        message: "No token provided" 
      });
      return;
    }

    const token = authHeader.replace("Bearer ", "");
    
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      
      const user = await prisma.users.findUnique({
        where: { id: decoded.userId },
        include: { Roles: true },
      });

      if (!user) {
        res.status(401).json({ 
          success: false,
          message: "User not found" 
        });
        return;
      }

      // Check if user is active
      if (user.status !== "Active") {
        res.status(403).json({ 
          success: false,
          message: "Account is inactive" 
        });
        return;
      }

      req.user = user;
      next();
    } catch (jwtError: any) {
      console.error('JWT error:', jwtError);
      res.status(401).json({ 
        success: false,
        message: "Invalid or expired token" 
      });
      return;
    }
  } catch (error) {
    console.error("Authentication error:", error);
    res.status(500).json({ 
      success: false,
      message: "Server error during authentication" 
    });
  }
};

/** Expand role aliases so seed names match route guards. */
function expandAllowedRoles(roles: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const role of roles) {
    allowed.add(role);
    const key = role.toLowerCase();
    if (key === "admin" || key === "administrator") {
      ["Admin", "Administrator", "Super Admin"].forEach((r) => allowed.add(r));
    }
    if (key === "super admin") {
      allowed.add("Super Admin");
    }
    if (key === "sales" || key === "sales executive") {
      ["Sales", "Sales Executive"].forEach((r) => allowed.add(r));
    }
    if (key === "sales manager") {
      allowed.add("Sales Manager");
    }
    // Store Manager only — do not fold Purchase/Inventory/Sales managers in
    if (key === "manager" || key === "store manager") {
      ["Manager", "Store Manager"].forEach((r) => allowed.add(r));
    }
    if (key === "purchase" || key === "purchase manager") {
      ["Purchase", "Purchase Manager"].forEach((r) => allowed.add(r));
    }
    if (key === "inventory" || key === "inventory manager") {
      ["Inventory", "Inventory Manager"].forEach((r) => allowed.add(r));
    }
    if (key === "technician" || key === "service technician") {
      ["Technician", "Service Technician"].forEach((r) => allowed.add(r));
    }
    if (key === "accountant") {
      allowed.add("Accountant");
    }
    if (key === "customer support") {
      allowed.add("Customer Support");
    }
  }
  return allowed;
}

export const authorize = (roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ 
        success: false,
        message: "Authentication required" 
      });
      return;
    }

    const userRole = req.user.Roles?.name;
    // Super Admin bypasses role gates
    if (userRole === "Super Admin") {
      next();
      return;
    }

    const allowed = expandAllowedRoles(roles);
    if (!userRole || !allowed.has(userRole)) {
      res.status(403).json({ 
        success: false,
        message: "Insufficient permissions" 
      });
      return;
    }

    next();
  };
};
