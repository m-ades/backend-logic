import { DataTypes, Model } from 'sequelize';
import { DEFAULT_LOGIC_SYSTEM, LOGIC_SYSTEMS } from '@logic-app/logic-engine/logicSystems.js';

export default function initCourse(sequelize) {
  class Course extends Model {}

  Course.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      semester: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      course_code: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      title: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      logic_system: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: DEFAULT_LOGIC_SYSTEM,
        validate: {
          isIn: [Object.keys(LOGIC_SYSTEMS)],
        },
      },
      is_active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      drop_lowest_n: {
        type: DataTypes.SMALLINT,
        allowNull: false,
        defaultValue: 2,
        validate: { isInt: true, min: 0, max: 10 },
      },
      created_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      sequelize,
      tableName: 'courses',
      timestamps: false,
      indexes: [
        {
          unique: true,
          fields: ['semester', 'course_code'],
        },
      ],
    }
  );

  return Course;
}
